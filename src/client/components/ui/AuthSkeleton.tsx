import { Logo } from '~/client/components/ui/Logo';

/** Full-screen placeholder shown while the session is being resolved. */
export function AuthSkeleton() {
  return (
    <div className="grid min-h-dvh place-items-center bg-desk-900 text-white">
      <div className="flex flex-col items-center gap-4 fade-up">
        <Logo />
        <p className="text-sm text-desk-400">Checking your session…</p>
      </div>
    </div>
  );
}
