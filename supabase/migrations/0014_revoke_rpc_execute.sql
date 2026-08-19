-- Lock down the SECURITY DEFINER RPC surface (billing + jobs/share).
--
-- The browser never calls these functions: every RPC goes through the server,
-- which previously used the published anon key. PostgREST also let ANY visitor
-- call them directly with that same anon key (it ships in the browser bundle),
-- so the write path was open: arbitrary credit changes, FX-rate tampering,
-- share-password brute force at full speed (bypassing the server-side rate
-- limit), and unrestricted shared-job writes.
--
-- Revoke EXECUTE from public/anon/authenticated on every SECURITY DEFINER
-- function and grant it to the service role only — the identity the server now
-- uses for all of them. The `jobs`/`billing_*` tables keep their RLS policies
-- and row grants untouched; this only closes the function call surface.
--
-- Also bounds the reconciliation sweep: `billing_stale_payments` now expires
-- checkouts abandoned for 7 days and only re-verifies rows touched within that
-- window (a failed charge notification is only ever premature for a short
-- time), capping how many Flutterwave verifies a sweep runs.

revoke execute on function public.billing_apply_usage(text, text, text, text) from public, anon, authenticated;
revoke execute on function public.billing_assert_credits(text, text) from public, anon, authenticated;
revoke execute on function public.billing_create_payment(text, text, text, text) from public, anon, authenticated;
revoke execute on function public.billing_create_payment(text, text, text, text, text) from public, anon, authenticated;
revoke execute on function public.billing_settle_payment(text) from public, anon, authenticated;
revoke execute on function public.billing_mark_payment_failed(text) from public, anon, authenticated;
revoke execute on function public.billing_get_fx() from public, anon, authenticated;
revoke execute on function public.billing_set_fx(text) from public, anon, authenticated;
revoke execute on function public.billing_grant_trial(text, text) from public, anon, authenticated;
revoke execute on function public.billing_expected_amount(text) from public, anon, authenticated;
revoke execute on function public.billing_stale_payments(text) from public, anon, authenticated;
revoke execute on function public.share_owner(text) from public, anon, authenticated;
revoke execute on function public.get_shared_job(text) from public, anon, authenticated;
revoke execute on function public.verify_share_password(text, text) from public, anon, authenticated;
revoke execute on function public.write_shared_job(text, text, jsonb) from public, anon, authenticated;
revoke execute on function public.jobs_fail_stale(timestamptz) from public, anon, authenticated;

-- Bounded reconcile sweep (see header comment).
create or replace function public.billing_stale_payments(p_older_than_minutes text)
returns text[]
language sql
security definer
set search_path = public, extensions
as $$
    update public.billing_payments
    set status = 'failed', updated_at = now()
    where status = 'pending'
      and created_at < now() - interval '7 days';
    select array(
        select tx_ref
        from public.billing_payments
        where status in ('pending', 'failed')
          and updated_at >= now() - interval '7 days'
          and updated_at < now() - (p_older_than_minutes::int || ' minutes')::interval
        limit 100
    )
$$;

grant execute on function public.billing_apply_usage(text, text, text, text) to service_role;
grant execute on function public.billing_assert_credits(text, text) to service_role;
grant execute on function public.billing_create_payment(text, text, text, text) to service_role;
grant execute on function public.billing_create_payment(text, text, text, text, text) to service_role;
grant execute on function public.billing_settle_payment(text) to service_role;
grant execute on function public.billing_mark_payment_failed(text) to service_role;
grant execute on function public.billing_get_fx() to service_role;
grant execute on function public.billing_set_fx(text) to service_role;
grant execute on function public.billing_grant_trial(text, text) to service_role;
grant execute on function public.billing_expected_amount(text) to service_role;
grant execute on function public.billing_stale_payments(text) to service_role;
grant execute on function public.share_owner(text) to service_role;
grant execute on function public.get_shared_job(text) to service_role;
grant execute on function public.verify_share_password(text, text) to service_role;
grant execute on function public.write_shared_job(text, text, jsonb) to service_role;
grant execute on function public.jobs_fail_stale(timestamptz) to service_role;

-- Make PostgREST pick up the privilege changes immediately.
notify pgrst, 'reload schema';
