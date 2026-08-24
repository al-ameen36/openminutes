import { AlertTriangle, RefreshCcw } from 'lucide-react';
import { Link } from '@tanstack/react-router';
import { Button } from './Button';
import { Logo } from './Logo';

/**
 * Full-screen error state. With onRetry it shows a retry button (and an
 * optional "New transcript" escape hatch); without one it shows a "Go home"
 * action, which is what share pages use.
 */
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
    <div className="min-h-dvh bg-desk-900 text-white">
      <div className="mx-auto flex min-h-dvh max-w-xl flex-col px-6 py-10">
        <header className="flex items-center justify-between">
          <Logo />
          <Link to="/" className="text-sm text-desk-400 transition-colors hover:text-white">
            Home
          </Link>
        </header>
        <div className="flex flex-1 flex-col items-center justify-center py-12 text-center fade-up">
          <span className="mb-6 grid size-14 place-items-center rounded-2xl bg-berry-500/15 text-berry-500">
            <AlertTriangle className="size-7" aria-hidden />
          </span>
          <h1 className="font-display text-3xl font-medium tracking-tight">{title}</h1>
          <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-desk-400">{message}</p>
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
                    className="rounded-full border border-desk-line px-5 py-3 text-sm font-medium text-desk-400 transition-colors hover:bg-white/5 hover:text-white"
                  >
                    New transcript
                  </Link>
                )}
              </>
            ) : (
              <Link
                to="/"
                className="inline-flex items-center gap-2 rounded-full bg-honey-400 px-6 py-3 text-sm font-semibold text-ink-950 transition-colors hover:bg-honey-300"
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
