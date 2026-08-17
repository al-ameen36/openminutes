-- Free trial: grants a brand-new account its first credits without a payment.
--
-- New users have no `billing_accounts` row until something settles (a topup or
-- a usage charge), which means `billing_assert_credits` answers `false` for
-- them and every paid action 402s. This function lets the server seed the
-- account with a trial balance (FREE_TRIAL_MINUTES) on first use, so a new
-- account can try transcription without paying — while still being metered
-- from then on.
--
-- The grant is a no-op for accounts that already have a row (`on conflict do
-- nothing`), so a spent trial or a paid account is never credited twice, and
-- re-granting on a later 402 is harmless. The trial minutes are an argument
-- rather than a constant so the server can configure them per deployment.
--
-- Run once against the project:
--   supabase db push   (or paste into Dashboard -> SQL editor)

create or replace function public.billing_grant_trial(p_user_id text, p_minutes text)
returns boolean
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
    insert into public.billing_accounts (user_id, credits_minutes)
    values (p_user_id::uuid, p_minutes::integer)
    on conflict (user_id) do nothing;
    return found;
end;
$$;

grant execute on function public.billing_grant_trial(text, text) to anon, authenticated;

-- Make PostgREST pick up the new function immediately.
notify pgrst, 'reload schema';