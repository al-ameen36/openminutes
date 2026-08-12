import { cn } from "~/client/lib/format";

/* ── Section ─────────────────────────────────────────────────────── */

export function Section({
  eyebrow,
  children,
}: {
  eyebrow: string;
  children: React.ReactNode;
}) {
  return (
    <section>
      <h2 className="mb-3 text-[11px] font-semibold uppercase tracking-[0.18em] text-desk-500">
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
  marker?: "decided" | "summary";
  onJump?: () => void;
}) {
  return (
    <li className="flex gap-3">
      <div className="flex flex-col items-center">
        <span
          className={cn(
            "mt-1 size-2 shrink-0 rounded-full",
            marker === "decided"
              ? "bg-leaf-500"
              : marker === "summary"
                ? "bg-desk-500"
                : "bg-honey-500",
          )}
          aria-hidden
        />
        <span className="my-1 w-px flex-1 bg-desk-line" aria-hidden />
      </div>
      <div className="pb-1">
        <p className="text-[15px] leading-relaxed text-white">{text}</p>
        <div className="mt-2 flex items-center gap-3">
          <span className="text-xs font-medium text-desk-400">{speaker}</span>
          {onJump && (
            <button
              type="button"
              onClick={onJump}
              className="text-xs text-honey-300 underline decoration-honey-400/40 underline-offset-2 transition-colors hover:text-honey-400"
            >
              See in transcript
            </button>
          )}
        </div>
      </div>
    </li>
  );
}
