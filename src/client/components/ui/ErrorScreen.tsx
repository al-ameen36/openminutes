import { AlertTriangle, RefreshCcw } from 'lucide-react';
import { Link } from '@tanstack/react-router';
import { Button } from './Button';
import { Logo } from './Logo';

export function ErrorScreen({
  title,
  message,
  onRetry,
  retrying = false,
  retryLabel,
  retryable = false,
}: {
  title: string;
  message: string;
  onRetry?: () => void;
  retrying?: boolean;
  retryLabel?: string;
  retryable?: boolean;
}) {
  return (
    <div className="relative min-h-dvh overflow-hidden bg-[#090A0F] text-white">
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
      <div className="relative z-10 mx-auto flex min-h-dvh max-w-md flex-col px-6 py-10">
        <header className="flex items-center justify-between">
          <Logo />
          <Link
            to="/"
            className="font-manrope text-xs font-bold uppercase tracking-wider text-slate-400 transition-colors hover:text-white"
          >
            Home
          </Link>
        </header>
        <div className="flex flex-1 flex-col items-center justify-center py-12 text-center">
          <span className="mb-6 grid size-14 place-items-center rounded-2xl border border-rose-500/20 bg-rose-500/10 text-rose-400 backdrop-blur-xl">
            <AlertTriangle className="size-7" aria-hidden />
          </span>
          <h1 className="font-manrope text-3xl font-black tracking-tight text-white">{title}</h1>
          <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-slate-400">{message}</p>
          <div className="mt-8 flex items-center gap-3">
            {onRetry ? (
              <>
                <Button size="large" onClick={onRetry} loading={retrying}>
                  {!retrying && <RefreshCcw className="size-4" aria-hidden />}
                  {retryLabel}
                </Button>
                {retryable && (
                  <Link
                    to="/"
                    className="rounded-2xl border border-white/10 px-5 py-3 text-sm font-medium text-slate-400 transition-colors hover:bg-white/[0.05] hover:text-white"
                  >
                    New transcript
                  </Link>
                )}
              </>
            ) : (
              <Link
                to="/"
                className="inline-flex items-center gap-2 rounded-2xl bg-amber-400 px-6 py-3 text-sm font-bold text-[#090A0F] transition-colors hover:bg-amber-300 active:scale-[0.98]"
              >
                <RefreshCcw className="size-4" aria-hidden />
                Go home
              </Link>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
