import { useMutation, useQuery } from '@tanstack/react-query';

import { isReady, useAuth } from '~/client/auth/session';
import { createCheckout, getBilling, resolveCheckout } from '~/client/lib/api';

/**
 * Live billing view (balance, FX rate, bundles). Pass a refetch interval so
 * the balance keeps polling right after a payment redirect while the webhook
 * settles. `refreshFx` is true only on the billing page, so a stale or missing
 * rate triggers the one daily Flutterwave fetch; the credits badge elsewhere
 * just reads the last known rate.
 */
export function useBilling(refetchIntervalMs: number | false = false, refreshFx = false) {
  const auth = useAuth();
  return useQuery({
    queryKey: ['billing', refreshFx ? 'refresh' : 'peek'],
    queryFn: () => getBilling(refreshFx),
    enabled: isReady(auth),
    refetchInterval: refetchIntervalMs,
  });
}

export function useCreateCheckout() {
  return useMutation({ mutationFn: createCheckout });
}

/** One-shot backup reconciliation, fired after a successful payment redirect. */
export function useResolveCheckout() {
  return useMutation({ mutationFn: resolveCheckout });
}
