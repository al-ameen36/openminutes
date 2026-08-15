-- Billing: prepaid minute credits, paid via Flutterwave in Naira.
--
-- Credits are priced in USD but every checkout is charged in NGN using a
-- daily cached Flutterwave USD->NGN rate plus a fixed margin (see
-- FLUTTERWAVE_* knobs in the server config). The server never touches these
-- tables from the browser: reads go through RLS (each account sees its own
-- rows) and every write goes through the SECURITY DEFINER functions below, so
-- the webhook can credit an account and `runJob` can debit it without any
-- signed-in token. Writes are idempotent on a transaction reference.
--
-- Run once against the project:
--   supabase db push   (or paste into Dashboard -> SQL editor)

create table if not exists public.billing_accounts (
    user_id         uuid        primary key,
    credits_minutes integer     not null default 0 check (credits_minutes >= 0),
    updated_at      timestamptz not null default now()
);

-- One row per Flutterwave checkout, created when the payment link is issued.
-- `status` guards the webhook: settle is a no-op unless the row is still
-- pending, so a retried notification can never double-credit.
create table if not exists public.billing_payments (
    tx_ref      text             primary key,
    user_id     uuid             not null,
    usd_amount  numeric(12, 4)   not null,
    minutes     integer          not null check (minutes > 0),
    currency    text             not null default 'NGN',
    status      text             not null default 'pending'
        check (status in ('pending', 'paid', 'failed')),
    created_at  timestamptz      not null default now(),
    updated_at  timestamptz      not null default now()
);

-- Ledger of every credit movement (topups and usage), keyed by an
-- application-chosen reference so the same event is never charged twice.
create table if not exists public.billing_transactions (
    reference   text        primary key,
    user_id     uuid        not null,
    kind        text        not null check (kind in ('topup', 'transcribe', 'ai')),
    minutes     integer     not null check (minutes <> 0),
    created_at  timestamptz not null default now()
);

-- The single daily Flutterwave USD->NGN rate, shared by all accounts.
create table if not exists public.fx_rates (
    id          integer      primary key default 1 check (id = 1),
    rate        numeric(12, 4) not null,
    fetched_at  timestamptz  not null default now()
);

alter table public.billing_accounts enable row level security;
alter table public.billing_payments enable row level security;
alter table public.billing_transactions enable row level security;
alter table public.fx_rates enable row level security;

-- Accounts only ever read their own balance/history; the webhook and the
-- background transcription run write through SECURITY DEFINER functions.
drop policy if exists "own billing account" on public.billing_accounts;
create policy "own billing account"
    on public.billing_accounts
    for select
    to authenticated
    using (auth.uid() = user_id);

drop policy if exists "own billing payments" on public.billing_payments;
create policy "own billing payments"
    on public.billing_payments
    for select
    to authenticated
    using (auth.uid() = user_id);

drop policy if exists "own billing transactions" on public.billing_transactions;
create policy "own billing transactions"
    on public.billing_transactions
    for select
    to authenticated
    using (auth.uid() = user_id);

grant select, insert, update, delete on public.billing_accounts to anon, authenticated;
grant select, insert, update, delete on public.billing_payments to anon, authenticated;
grant select, insert, update, delete on public.billing_transactions to anon, authenticated;
grant select, insert, update, delete on public.fx_rates to anon, authenticated;

-- All RPC parameters are text (like every other function in this project):
-- PostgREST resolves named arguments against the schema cache, and a JSON
-- body of plain strings matches `text` params reliably. Numeric values are
-- cast on this side.
--
-- Applies a usage charge (positive minutes) or refund (negative minutes).
-- Idempotent on the reference: replaying the same charge is a no-op. The
-- balance is clamped at zero so a long meeting can never send an account
-- negative. Returns the account's new balance.
create or replace function public.billing_apply_usage(
    p_user_id text,
    p_reference text,
    p_minutes text,
    p_kind text
)
returns integer
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
    v_user_id uuid := p_user_id::uuid;
    v_minutes integer := p_minutes::integer;
    v_balance integer;
begin
    if p_kind not in ('topup', 'transcribe', 'ai') then
        raise exception 'billing: unknown kind %', p_kind;
    end if;

    insert into public.billing_transactions (reference, user_id, kind, minutes)
    values (p_reference, v_user_id, p_kind, v_minutes)
    on conflict (reference) do nothing;

    if found then
        insert into public.billing_accounts (user_id, credits_minutes)
        values (v_user_id, greatest(0, -v_minutes))
        on conflict (user_id) do update
            set credits_minutes = greatest(0, billing_accounts.credits_minutes + v_minutes),
                updated_at = now();
    end if;

    select credits_minutes into v_balance
    from public.billing_accounts
    where user_id = v_user_id;
    return coalesce(v_balance, 0);
end;
$$;

-- Whether an account currently has at least the requested credits.
create or replace function public.billing_assert_credits(p_user_id text, p_needed text)
returns boolean
language sql
security definer
set search_path = public, extensions
stable
as $$
    select coalesce((
        select credits_minutes >= p_needed::integer
        from public.billing_accounts
        where user_id = p_user_id::uuid
    ), false)
$$;

-- Records a checkout so the webhook knows how many minutes to credit.
-- Returns false when the reference is already taken.
create or replace function public.billing_create_payment(
    p_user_id text,
    p_tx_ref text,
    p_usd_amount text,
    p_minutes text
)
returns boolean
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
    insert into public.billing_payments (tx_ref, user_id, usd_amount, minutes)
    values (p_tx_ref, p_user_id::uuid, p_usd_amount::numeric, p_minutes::integer);
    return found;
end;
$$;

-- Settles a successful webhook notification. Credits the minutes recorded at
-- checkout exactly once (a retried notification is a no-op), regardless of how
-- the FX rate moved in between. Returns the credited minutes, or 0 when there
-- is nothing to settle.
create or replace function public.billing_settle_payment(p_tx_ref text)
returns integer
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
    r public.billing_payments;
begin
    select * into r
    from public.billing_payments
    where tx_ref = p_tx_ref
    for update;

    if not found or r.status <> 'pending' then
        return 0;
    end if;

    update public.billing_payments
    set status = 'paid', updated_at = now()
    where tx_ref = p_tx_ref;

    insert into public.billing_accounts (user_id, credits_minutes)
    values (r.user_id, r.minutes)
    on conflict (user_id) do update
        set credits_minutes = billing_accounts.credits_minutes + r.minutes,
            updated_at = now();

    insert into public.billing_transactions (reference, user_id, kind, minutes)
    values (p_tx_ref, r.user_id, 'topup', r.minutes)
    on conflict (reference) do nothing;

    return r.minutes;
end;
$$;

-- Marks a checkout as failed (Flutterwave charge.failed notification).
create or replace function public.billing_mark_payment_failed(p_tx_ref text)
returns void
language sql
security definer
set search_path = public, extensions
as $$
    update public.billing_payments
    set status = 'failed', updated_at = now()
    where tx_ref = p_tx_ref
$$;

-- The currently cached daily rate, or null before the first fetch.
create or replace function public.billing_get_fx()
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
stable
as $$
declare
    r public.fx_rates;
begin
    select * into r from public.fx_rates limit 1;
    if not found then
        return null;
    end if;
    return jsonb_build_object(
        'rate', r.rate,
        'fetchedAt', to_char(r.fetched_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
    );
end;
$$;

-- Stores the daily rate (single shared row).
create or replace function public.billing_set_fx(p_rate text)
returns void
language sql
security definer
set search_path = public, extensions
as $$
    insert into public.fx_rates (id, rate, fetched_at)
    values (1, p_rate::numeric, now())
    on conflict (id) do update
        set rate = excluded.rate, fetched_at = now()
$$;

-- Owner of a shared workspace, so share-driven AI runs are billed to the
-- workspace owner rather than the visitor.
create or replace function public.share_owner(p_token text)
returns uuid
language sql
security definer
set search_path = public, extensions
stable
as $$
    select owner_id from public.jobs where share_token = p_token
$$;

grant execute on function public.billing_apply_usage(text, text, text, text) to anon, authenticated;
grant execute on function public.billing_assert_credits(text, text) to anon, authenticated;
grant execute on function public.billing_create_payment(text, text, text, text) to anon, authenticated;
grant execute on function public.billing_settle_payment(text) to anon, authenticated;
grant execute on function public.billing_mark_payment_failed(text) to anon, authenticated;
grant execute on function public.billing_get_fx() to anon, authenticated;
grant execute on function public.billing_set_fx(text) to anon, authenticated;
grant execute on function public.share_owner(text) to anon, authenticated;

-- Make PostgREST pick up the functions above immediately. If you already ran
-- an earlier copy of this migration, run `notify pgrst, 'reload schema';`
-- yourself once so the schema cache sees the new signatures.
notify pgrst, 'reload schema';