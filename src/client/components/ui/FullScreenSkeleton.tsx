import { Logo } from './Logo';

/** Full-screen centered loading placeholder (workspace, shared workspace, …). */
export function FullScreenSkeleton({ label }: { label: string }) {
  return (
    <div className="grid min-h-dvh place-items-center bg-desk-900 text-white">
      <div className="flex flex-col items-center gap-4 fade-up">
        <Logo />
        <p className="text-sm text-desk-400">{label}</p>
      </div>
    </div>
  );
}
