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
  const [settling, setSettling] = useState(wasSuccessful);
  const billing = useBilling(settling ? SETTLE_POLL_MS : false, true);
  const checkout = useCreateCheckout();
  const resolveCheckout = useResolveCheckout();
  const resolveFired = useRef(false);

  const [selectedUsd, setSelectedUsd] = useState<number | null>(null);
  const [customUsd, setCustomUsd] = useState('');

  useEffect(() => {
    if (paymentStatus && window.history.replaceState) {
      window.history.replaceState(null, '', window.location.pathname);
    }
  }, [paymentStatus]);

  useEffect(() => {
    if (!settling) return;
    const timer = window.setTimeout(() => setSettling(false), SETTLE_POLL_WINDOW_MS);
    return () => window.clearTimeout(timer);
  }, [settling]);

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
    <div className="relative min-h-dvh overflow-hidden bg-[#090A0F] text-white">
      {/* Ambient glows */}
      <div
        aria-hidden
        className="pointer-events-none absolute -left-32 -top-32 h-[500px] w-[500px] rounded-full bg-rose-600/15 blur-[120px]"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute -right-32 top-1/3 h-[500px] w-[500px] rounded-full bg-indigo-600/10 blur-[140px]"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-[0.035] mix-blend-overlay"
        style={{
          backgroundImage: `url("data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='noiseFilter'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.8' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23noiseFilter)'/%3E%3C/svg%3E")`,
        }}
      />

      <div className="relative mx-auto flex min-h-dvh max-w-md flex-col px-6 pb-16 pt-8 sm:px-6">
        {/* ── SHARED NAVBAR ──────────────────────────────────────── */}
        <header className="relative z-20 flex shrink-0 items-center justify-between pt-0 pb-4">
          <Link to="/">
            <Logo />
          </Link>
          {auth.status === 'signed-in' && (
            <UserMenu email={auth.user.email} avatarUrl={auth.user.avatarUrl} signedIn={true} />
          )}
        </header>

        <main className="flex-1 py-12">
          <p className="mb-3 font-manrope inline-flex items-center gap-2 text-[11px] font-extrabold uppercase tracking-widest text-slate-400">
            <span className="h-px w-6 bg-amber-400/60" aria-hidden />
            Prepaid credits
          </p>
          <h1 className="font-manrope text-4xl font-black tracking-tight text-white">
            Add credits
          </h1>
          <p className="mt-3 max-w-lg text-[15px] leading-relaxed text-slate-400">
            Every minute of transcription uses 1 credit; each AI minutes run uses{' '}
            {billing.data?.aiRunCredits ?? 'a few'} credits. Prices are in USD — pay in Naira at
            today&apos;s rate.
          </p>

          {billing.isLoading ? (
            <div className="mt-10 h-64 animate-pulse rounded-3xl border border-white/10 bg-white/[0.03]" />
          ) : !billing.data?.enabled ? (
            <div className="mt-10 rounded-2xl border border-white/10 bg-white/[0.03] px-6 py-10 text-center backdrop-blur-xl">
              <p className="text-sm text-slate-400">
                Payments aren&apos;t available on this server right now.
              </p>
            </div>
          ) : (
            <>
              {(paymentStatus === 'successful' || paymentStatus === 'completed') && (
                <p className="mt-6 inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-4 py-2 text-sm text-emerald-400">
                  <CheckCircle2 className="size-4" aria-hidden />
                  Payment received — your credits should appear in a moment.
                </p>
              )}
              {(paymentStatus === 'failed' || paymentStatus === 'cancelled') && (
                <p className="mt-6 inline-flex items-center gap-2 rounded-full border border-rose-500/30 bg-rose-500/10 px-4 py-2 text-sm text-rose-400">
                  <XCircle className="size-4" aria-hidden />
                  Payment wasn&apos;t completed. Your credits were not changed.
                </p>
              )}

              {/* ── Balance Card ── */}
              <section className="mt-10 rounded-3xl border border-white/10 bg-white/[0.03] p-6 backdrop-blur-xl">
                <div className="flex items-end justify-between">
                  <div>
                    <span className="font-manrope text-[11px] font-extrabold uppercase tracking-widest text-slate-400">
                      Balance
                    </span>
                    <p className="mt-1 font-manrope text-3xl font-black text-amber-300">
                      {billing.data.balanceMinutes.toLocaleString()}
                      <span className="ml-2 text-base font-normal text-slate-400">credits</span>
                    </p>
                  </div>
                  {billing.data.fxRateNgn != null && (
                    <p className="text-right text-xs leading-relaxed text-slate-500">
                      1 USD ≈ ₦{billing.data.fxRateNgn.toLocaleString()}
                      <span className="block">refreshed daily</span>
                    </p>
                  )}
                </div>
              </section>

              {/* ── Bundles ── */}
              <section className="mt-8">
                <span className="mb-3 block font-manrope text-[11px] font-extrabold uppercase tracking-widest text-slate-400">
                  Bundles
                </span>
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
                        'rounded-2xl border px-5 py-4 text-left transition-all duration-300',
                        selectedUsd === bundle.usd
                          ? 'border-amber-400/70 bg-amber-400/[0.08] shadow-[0_0_25px_-5px_rgba(251,191,36,0.15)]'
                          : 'border-white/10 bg-white/[0.03] hover:border-white/25 hover:bg-white/[0.05]',
                      )}
                    >
                      <span className="block font-manrope text-2xl font-black text-white">
                        ${bundle.usd}
                      </span>
                      <span className="mt-1 block text-sm text-slate-400">
                        {bundle.minutes.toLocaleString()} credits
                      </span>
                      <span className="mt-2 block text-xs text-amber-300/80">
                        ≈ ₦{bundle.naira != null ? bundle.naira.toLocaleString() : '—'}
                      </span>
                    </button>
                  ))}
                </div>
              </section>

              {/* ── Custom Amount ── */}
              <section className="mt-8">
                <span className="mb-3 block font-manrope text-[11px] font-extrabold uppercase tracking-widest text-slate-400">
                  Custom amount
                </span>
                <div className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.03] px-5 py-4 backdrop-blur-xl focus-within:border-white/25 focus-within:bg-white/[0.05] transition-all duration-300">
                  <span className="text-xl text-slate-400">$</span>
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
                    className="w-full bg-transparent text-2xl font-medium text-white outline-none placeholder:text-slate-600"
                    aria-label="Custom top-up in USD"
                  />
                  <span className="shrink-0 text-sm text-slate-500">
                    {customValid
                      ? `≈ ${payMinutes?.toLocaleString() ?? '—'} credits`
                      : `min $${billing.data.minPurchaseUsd}`}
                    {customValid && customNaira != null && (
                      <span className="ml-2 text-amber-300/80">
                        ₦{customNaira.toLocaleString()}
                      </span>
                    )}
                  </span>
                </div>
              </section>

              {/* ── Pay Button ── */}
              <div className="mt-8 flex flex-col items-start gap-4 sm:flex-row sm:items-center">
                <button
                  type="button"
                  onClick={handlePay}
                  disabled={payUsd == null || checkout.isPending}
                  className="inline-flex items-center gap-2 rounded-2xl border border-white/10 bg-white/[0.05] px-6 py-3 text-sm font-bold text-white backdrop-blur-xl transition-all duration-300 hover:border-white/20 hover:bg-white/[0.08] disabled:cursor-not-allowed disabled:opacity-50"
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
                  <p className="text-sm text-rose-400">{checkout.error.message}</p>
                )}
              </div>

              <p className="mt-10 inline-flex items-center gap-2 text-xs text-slate-500">
                <ShieldCheck className="size-3.5" aria-hidden />
                Checkout is handled by Flutterwave. You&apos;ll return here automatically once paid.
              </p>
            </>
          )}
        </main>
      </div>
    </div>
  );
}
