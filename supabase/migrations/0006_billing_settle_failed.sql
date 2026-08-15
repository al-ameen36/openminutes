-- Billing hardening for settlement reliability.
--
-- Two problems fixed:
--
-- 1. Flutterwave can send a `charge.completed` notification with status
--    `failed` a moment before the matching `successful` one (or the customer
--    retries after a provisional failure). `billing_settle_payment` previously
--    only settled rows still `pending`, so a prematurely-failed checkout could
--    never be credited even though the charge went through. Settle now accepts
--    `pending` or `failed` rows (only `paid` is terminal), so the resolve
--    sweep and the webhook can still credit a real payment.
--
-- 2. The webhook/resolve flow now verifies the charged amount against what was
--    recorded at checkout before crediting, per the Flutterwave guidance to
--    check status, amount, currency and reference. Checkouts now store the
--    Naira amount they were issued at (`naira_amount`); `billing_expected_amount`
--    exposes it to the server, and `billing_stale_payments` feeds the hourly
--    reconciliation sweep.
--
-- Run once against the project (after 0005):
--   supabase db push   (or paste into Dashboard -> SQL editor)

-- Existing checkouts (created before this migration) have no recorded Naira
-- amount; 0 is treated by the server as "unknown" and the amount check is
-- skipped for them.
alter table public.billing_payments
    add column if not exists naira_amount numeric(12, 4) not null default 0;

-- Checkout now records the exact Naira amount charged, so a later webhook or
-- resolve pass can verify it against the Flutterwave transaction.
create or replace function public.billing_create_payment(
    p_user_id text,
    p_tx_ref text,
    p_usd_amount text,
    p_minutes text,
    p_naira_amount text
)
returns boolean
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
    insert into public.billing_payments (tx_ref, user_id, usd_amount, minutes, naira_amount)
    values (p_tx_ref, p_user_id::uuid, p_usd_amount::numeric, p_minutes::integer, p_naira_amount::numeric);
    return found;
end;
$$;

-- Settles a successful webhook notification. Credits the minutes recorded at
-- checkout exactly once (a retried notification is a no-op), regardless of how
-- the FX rate moved in between. `failed` rows are still settleable so a
-- premature failure notification can't strand a payment that went through.
-- Returns the credited minutes, or 0 when there is nothing to settle.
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

    if not found or r.status = 'paid' then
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

-- The Naira amount a checkout was issued at (0 for checkouts created before
-- migration 0006, which the server treats as "unknown").
create or replace function public.billing_expected_amount(p_tx_ref text)
returns numeric
language sql
security definer
set search_path = public, extensions
stable
as $$
    select naira_amount
    from public.billing_payments
    where tx_ref = p_tx_ref
$$;

-- The pending/failed checkouts old enough for the hourly reconciliation sweep
-- to re-verify against Flutterwave and settle.
create or replace function public.billing_stale_payments(p_older_than_minutes text)
returns text[]
language sql
security definer
set search_path = public, extensions
stable
as $$
    select array(
        select tx_ref
        from public.billing_payments
        where status in ('pending', 'failed')
          and updated_at < now() - (p_older_than_minutes::int || ' minutes')::interval
    )
$$;

grant execute on function public.billing_create_payment(text, text, text, text, text) to anon, authenticated;
grant execute on function public.billing_settle_payment(text) to anon, authenticated;
grant execute on function public.billing_expected_amount(text) to anon, authenticated;
grant execute on function public.billing_stale_payments(text) to anon, authenticated;

-- Make PostgREST pick up the functions above immediately.
notify pgrst, 'reload schema';