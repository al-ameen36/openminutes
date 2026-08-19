-- DB-backed app settings and grant-the-trial-on-activation.
--
-- Two knobs that are hardcoded in SQL become rows in a small key/value table,
-- so the operator can change them from the dashboard without editing a
-- migration or redeploying:
--
--   free_trial_minutes        default 60  — granted to a new account the
--                                          moment it becomes active (email
--                                          confirmed), by the trigger below.
--   stale_payment_expiry_days default 7   — how long an abandoned checkout
--                                          stays pending before the sweep
--                                          fails it (billing_stale_payments).
--
-- The trigger fires on activation, not signup: OAuth sign-ups arrive with
-- email_confirmed_at already set (an INSERT), email sign-ups set it later when
-- the user clicks the confirmation link (an UPDATE). Both hit the same WHEN
-- clause. The grant is idempotent through billing_grant_trial's `on conflict
-- do nothing`, so a re-confirmation or a row seeded earlier by the server-side
-- lazy grant is never credited twice. The server never reads this table for
-- the trial amount: it only reads the resulting balance.
--
-- Run once against the project:
--   supabase db push   (or paste into Dashboard -> SQL editor)

create table if not exists public.app_settings (
    key         text        primary key,
    value       text        not null,
    updated_at  timestamptz not null default now()
);

alter table public.app_settings enable row level security;

-- Server-only: read by the SECURITY DEFINER functions below and by the server
-- via the service role. No anon/authenticated grants, so the browser can never
-- read or tamper with deployment settings.
grant select, insert, update on public.app_settings to service_role;

insert into public.app_settings (key, value) values
    ('free_trial_minutes',        '60'),
    ('stale_payment_expiry_days', '7')
on conflict (key) do nothing;

-- Grants the configured trial once an account becomes active (email confirmed).
-- Amount is read from app_settings; falls back to 60 when the row is missing.
create or replace function public.grant_trial_on_activation()
returns trigger
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
    v_minutes text;
begin
    select value into v_minutes
    from public.app_settings
    where key = 'free_trial_minutes';
    perform public.billing_grant_trial(new.id::text, coalesce(v_minutes, '60'));
    return new;
end;
$$;

create trigger grant_trial_on_activation
after insert or update of email_confirmed_at on auth.users
for each row
when (new.email_confirmed_at is not null)
execute function public.grant_trial_on_activation();

-- The reconciliation sweep now reads its abandoned-checkout expiry from
-- app_settings instead of the hardcoded 7-day literal. Signature and grants
-- are unchanged (create or replace preserves them).
create or replace function public.billing_stale_payments(p_older_than_minutes text)
returns text[]
language sql
security definer
set search_path = public, extensions
as $$
    update public.billing_payments
    set status = 'failed', updated_at = now()
    where status = 'pending'
      and created_at < now() - (coalesce((
              select value::integer
              from public.app_settings
              where key = 'stale_payment_expiry_days'
          ), 7) || ' days')::interval;
    select array(
        select tx_ref
        from public.billing_payments
        where status in ('pending', 'failed')
          and updated_at >= now() - (coalesce((
                  select value::integer
                  from public.app_settings
                  where key = 'stale_payment_expiry_days'
              ), 7) || ' days')::interval
          and updated_at < now() - (p_older_than_minutes::int || ' minutes')::interval
        limit 100
    )
$$;

-- Make PostgREST pick up the table and function changes immediately.
notify pgrst, 'reload schema';