import { cn } from '~/client/lib/format';

/* ── Section ─────────────────────────────────────────────────────── */

export function Section({ eyebrow, children }: { eyebrow: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="mb-4 flex items-center gap-2 font-manrope text-[11px] font-bold uppercase tracking-widest text-slate-400">
        <span className="size-1.5 rounded-full bg-amber-500 shadow-[0_0_8px_rgba(245,158,11,0.8)]" />
        {eyebrow}
      </h2>
      {children}
    </section>
  );
}

/* ── PointRow ─────────────────────────────────────────────────────── */

export function PointRow({
  speaker,
  text,
  marker,
  onJump,
}: {
  speaker: string;
  text: string;
  marker?: 'decided' | 'summary';
  onJump?: () => void;
}) {
  return (
    <li className="flex gap-3">
      <div className="flex flex-col items-center">
        <span
          className={cn(
            'mt-1 size-2 shrink-0 rounded-full',
            marker === 'decided'
              ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]'
              : marker === 'summary'
                ? 'bg-slate-400'
                : 'bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.8)]',
          )}
          aria-hidden
        />
        <span className="my-1 w-px flex-1 bg-white/10" aria-hidden />
      </div>
      <div className="pb-1">
        <p className="text-[15px] leading-relaxed text-slate-100">{text}</p>
        <div className="mt-2 flex items-center gap-3">
          <span className="text-xs font-medium text-slate-400">{speaker}</span>
          {onJump && (
            <button
              type="button"
              onClick={onJump}
              className="text-xs text-amber-400 underline decoration-amber-400/40 underline-offset-2 transition-colors hover:text-amber-300"
            >
              See in transcript
            </button>
          )}
        </div>
      </div>
    </li>
  );
}
