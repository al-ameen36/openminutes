-- Fix inverted sign in billing_apply_usage: a usage charge is called with
-- positive minutes (see debitUsage in src/server/billing.ts) and must REDUCE
-- the balance, while a refund passes negative minutes and must increase it.
-- The original migration added v_minutes, so every transcription topped the
-- account up instead of metering it. Recreate the function unchanged except
-- for the balance update sign (also kept consistent with the insert branch,
-- which seeds a new account with greatest(0, -v_minutes)).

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
            set credits_minutes = greatest(0, billing_accounts.credits_minutes - v_minutes),
                updated_at = now();
    end if;

    select credits_minutes into v_balance
    from public.billing_accounts
    where user_id = v_user_id;
    return coalesce(v_balance, 0);
end;
$$;

-- Make PostgREST pick up the updated function immediately.
notify pgrst, 'reload schema';