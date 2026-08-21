import { useEffect, useMemo, useRef, useState } from 'react';
import { createFileRoute, Link, useLocation } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowRight, CheckCircle2, Coins, Loader2, ShieldCheck, XCircle } from 'lucide-react';

import { useRequireAuth } from '~/client/auth/session';
import { AuthSkeleton } from '~/client/components/ui/AuthSkeleton';
import { Logo } from '~/client/components/ui/Logo';
import { UserMenu } from '~/client/components/ui/UserMenu';
import { cn } from '~/client/lib/format';
import { useBilling, useCreateCheckout, useResolveCheckout } from '~/client/hooks/useBilling';

export const Route = createFileRoute('/billing')({
  component: BillingPage,
});

const MAX_CUSTOM_USD = 500;

/** How long the balance keeps polling after a successful payment redirect. */
const SETTLE_POLL_MS = 3000;
const SETTLE_POLL_WINDOW_MS = 90_000;

function BillingPage() {
  const auth = useRequireAuth();
  const location = useLocation();
  const queryClient = useQueryClient();
  const search = location.search as Record<string, unknown>;
  const paymentStatus = typeof search.status === 'string' ? search.status : null;
  const wasSuccessful = paymentStatus === 'successful' || paymentStatus === 'completed';
  // Right after a successful redirect the webhook may still be settling, so
  // poll the balance until it catches up. Kept in state (not derived from the
  // URL) because the effect below drops ?status= to keep the URL clean — and
  // that must not cancel the poll before the webhook lands.
  const [settling, setSettling] = useState(wasSuccessful);
  const billing = useBilling(settling ? SETTLE_POLL_MS : false, true);
  const checkout = useCreateCheckout();
  const resolveCheckout = useResolveCheckout();
  const resolveFired = useRef(false);

  const [selectedUsd, setSelectedUsd] = useState<number | null>(null);
  const [customUsd, setCustomUsd] = useState('');

  // Drop the ?status= query so the URL stays clean; the poll window is bounded
  // by state instead so it can't run forever.
  useEffect(() => {
    if (paymentStatus && window.history.replaceState) {
      window.history.replaceState(null, '', window.location.pathname);
    }
  }, [paymentStatus]);

  // Stop polling once the settlement window has elapsed.
  useEffect(() => {
    if (!settling) return;
    const timer = window.setTimeout(() => setSettling(false), SETTLE_POLL_WINDOW_MS);
    return () => window.clearTimeout(timer);
  }, [settling]);

  // Backup reconciliation: settle any checkout Flutterwave reports as paid but
  // the webhook hasn't credited yet, so a late/lost webhook can't strand it.
  // Fires only once signed in: a tokenless request sent while the session was
  // still loading would get a 401 that — arriving after sign-in — could boot
  // the just-signed-in user back to /sign-in.
  useEffect(() => {
    if (wasSuccessful && auth.status === 'signed-in' && !resolveFired.current) {
      resolveFired.current = true;
      resolveCheckout.mutate(undefined, {
        onSettled: () => {
          queryClient.invalidateQueries({ queryKey: ['billing'] });
        },
      });
    }
  }, [wasSuccessful, auth.status, resolveCheckout, queryClient]);

  const customNumber = Number.parseFloat(customUsd);
  const minPurchaseUsd = billing.data?.minPurchaseUsd ?? 0;
  const customValid =
    Number.isFinite(customNumber) &&
    customNumber >= minPurchaseUsd &&
    customNumber <= MAX_CUSTOM_USD;
  const customNaira =
    billing.data?.fxRateNgn != null && Number.isFinite(customNumber)
      ? Math.ceil(customNumber * billing.data.fxRateNgn)
      : null;

  const payUsd = selectedUsd ?? (customValid ? customNumber : null);
  const payMinutes = useMemo(() => {
    if (payUsd == null || !billing.data) return null;
    if (selectedUsd != null) {
      const bundle = billing.data.bundlesUsd.find((b) => b.usd === selectedUsd);
      return bundle?.minutes ?? null;
    }
    return Math.max(1, Math.round(payUsd * billing.data.creditsPerUsd));
  }, [payUsd, selectedUsd, billing.data]);

  if (!auth || (auth.status !== 'signed-in' && auth.status !== 'disabled')) {
    return <AuthSkeleton />;
  }

  const handlePay = () => {
    if (payUsd == null) return;
    checkout.mutate(
      selectedUsd != null ? { bundleUsd: selectedUsd } : { usdAmount: customNumber },
      {
        onSuccess: (result) => {
          window.location.assign(result.link);
        },
      },
    );
  };

  return (
    <div className="relative min-h-dvh overflow-hidden bg-desk-900 text-white">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(60% 45% at 50% -5%, rgb(233 171 68 / 0.13), transparent 70%), radial-gradient(40% 35% at 85% 100%, rgb(96 105 140 / 0.16), transparent 70%)',
        }}
      />
      <div className="relative mx-auto flex min-h-dvh max-w-2xl flex-col px-6 pb-16 pt-8 sm:px-8">
        <header className="relative z-50 flex items-center justify-between">
          <Link to="/">
            <Logo />
          </Link>
          {auth.status === 'signed-in' && (
            <UserMenu email={auth.user.email} avatarUrl={auth.user.avatarUrl} signedIn={true} />
          )}
        </header>

        <main className="flex-1 py-12">
          <p className="mb-3 inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.22em] text-desk-400">
            <span className="h-px w-6 bg-honey-400/60" aria-hidden />
            Prepaid credits
          </p>
          <h1 className="font-display text-4xl font-medium tracking-tight">Add credits</h1>
          <p className="mt-3 max-w-lg text-[15px] leading-relaxed text-desk-400">
            Every minute of transcription uses 1 credit; each AI minutes run uses{' '}
            {billing.data?.aiRunCredits ?? 'a few'} credits. Prices are in USD — pay in Naira at
            today&apos;s rate.
          </p>

          {billing.isLoading ? (
            <div className="mt-10 h-64 animate-pulse rounded-3xl border border-desk-line bg-white/[0.03]" />
          ) : !billing.data?.enabled ? (
            <div className="mt-10 rounded-2xl border border-desk-line px-6 py-10 text-center">
              <p className="text-sm text-desk-400">
                Payments aren&apos;t available on this server right now.
              </p>
            </div>
          ) : (
            <>
              {(paymentStatus === 'successful' || paymentStatus === 'completed') && (
                <p className="mt-6 inline-flex items-center gap-2 rounded-full border border-leaf-500/30 bg-leaf-500/10 px-4 py-2 text-sm text-leaf-500">
                  <CheckCircle2 className="size-4" aria-hidden />
                  Payment received — your credits should appear in a moment.
                </p>
              )}
              {(paymentStatus === 'failed' || paymentStatus === 'cancelled') && (
                <p className="mt-6 inline-flex items-center gap-2 rounded-full border border-berry-500/30 bg-berry-500/10 px-4 py-2 text-sm text-berry-400">
                  <XCircle className="size-4" aria-hidden />
                  Payment wasn&apos;t completed. Your credits were not changed.
                </p>
              )}

              <section className="mt-10 flex items-end justify-between rounded-3xl border border-desk-line bg-white/[0.03] px-6 py-5">
                <div>
                  <p className="text-xs uppercase tracking-wider text-desk-500">Balance</p>
                  <p className="mt-1 font-display text-3xl font-medium text-honey-300">
                    {billing.data.balanceMinutes.toLocaleString()}
                    <span className="ml-2 text-base font-normal text-desk-400">credits</span>
                  </p>
                </div>
                {billing.data.fxRateNgn != null && (
                  <p className="text-right text-xs leading-relaxed text-desk-500">
                    1 USD ≈ ₦{billing.data.fxRateNgn.toLocaleString()}
                    <span className="block">refreshed daily</span>
                  </p>
                )}
              </section>

              <section className="mt-8">
                <h2 className="mb-3 text-xs font-semibold uppercase tracking-[0.22em] text-desk-400">
                  Bundles
                </h2>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  {billing.data.bundlesUsd.map((bundle) => (
                    <button
                      key={bundle.usd}
                      type="button"
                      onClick={() => {
                        setSelectedUsd(bundle.usd);
                        setCustomUsd('');
                      }}
                      className={cn(
                        'rounded-2xl border px-5 py-4 text-left transition-colors',
                        selectedUsd === bundle.usd
                          ? 'border-honey-400/70 bg-honey-400/15'
                          : 'border-desk-line bg-white/[0.03] hover:border-honey-400/40 hover:bg-white/5',
                      )}
                    >
                      <span className="block font-display text-2xl font-medium">${bundle.usd}</span>
                      <span className="mt-1 block text-sm text-desk-400">
                        {bundle.minutes.toLocaleString()} credits
                      </span>
                      <span className="mt-2 block text-xs text-honey-300/80">
                        ≈ ₦{bundle.naira != null ? bundle.naira.toLocaleString() : '—'}
                      </span>
                    </button>
                  ))}
                </div>
              </section>

              <section className="mt-8">
                <h2 className="mb-3 text-xs font-semibold uppercase tracking-[0.22em] text-desk-400">
                  Custom amount
                </h2>
                <div className="flex items-center gap-3 rounded-2xl border border-desk-line bg-white/[0.03] px-5 py-4">
                  <span className="text-xl text-desk-400">$</span>
                  <input
                    type="number"
                    inputMode="decimal"
                    min={billing.data.minPurchaseUsd}
                    max={MAX_CUSTOM_USD}
                    step="1"
                    value={customUsd}
                    onChange={(e) => {
                      setCustomUsd(e.target.value);
                      setSelectedUsd(null);
                    }}
                    placeholder={String(billing.data.minPurchaseUsd)}
                    className="w-full bg-transparent text-2xl font-medium text-white outline-none placeholder:text-desk-600"
                    aria-label="Custom top-up in USD"
                  />
                  <span className="shrink-0 text-sm text-desk-500">
                    {customValid
                      ? `≈ ${payMinutes?.toLocaleString() ?? '—'} credits`
                      : `min $${billing.data.minPurchaseUsd}`}
                    {customValid && customNaira != null && (
                      <span className="ml-2 text-honey-300/80">
                        ₦{customNaira.toLocaleString()}
                      </span>
                    )}
                  </span>
                </div>
              </section>

              <div className="mt-8 flex flex-col items-start gap-4 sm:flex-row sm:items-center">
                <button
                  type="button"
                  onClick={handlePay}
                  disabled={payUsd == null || checkout.isPending}
                  className="inline-flex items-center gap-2 rounded-full bg-honey-400 px-6 py-3 text-sm font-semibold text-ink-950 transition-colors hover:bg-honey-300 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {checkout.isPending ? (
                    <Loader2 className="size-4 animate-spin" aria-hidden />
                  ) : (
                    <Coins className="size-4" aria-hidden />
                  )}
                  Pay in Naira
                  <ArrowRight className="size-4" aria-hidden />
                </button>
                {checkout.error && (
                  <p className="text-sm text-berry-400">{checkout.error.message}</p>
                )}
              </div>

              <p className="mt-10 inline-flex items-center gap-2 text-xs text-desk-500">
                <ShieldCheck className="size-3.5" aria-hidden />
                Checkout is handled by Flutterwave. You'll return here automatically once paid.
              </p>
            </>
          )}
        </main>
      </div>
    </div>
  );
}
