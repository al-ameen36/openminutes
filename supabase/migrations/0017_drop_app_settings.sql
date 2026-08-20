-- Revert migration 0016: drop the app_settings table, the activation trigger,
-- and restore billing_stale_payments to its original hardcoded form.
--
-- The server reads FREE_TRIAL_MINUTES from the env (config.ts) and calls
-- billing_grant_trial directly; the DB trigger is no longer needed.
-- billing_stale_payments goes back to a simple interval threshold with no
-- app_settings lookup.
--
-- Run once against the project:
--   supabase db push   (or paste into Dashboard -> SQL editor)

drop trigger if exists grant_trial_on_activation on auth.users;
drop function if exists public.grant_trial_on_activation();
drop table if exists public.app_settings;

-- Restore the original billing_stale_payments from migration 0006: selects
-- pending/failed checkouts older than the threshold, no update, no
-- app_settings lookup.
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

notify pgrst, 'reload schema';
