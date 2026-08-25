import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Voice-recorder interface with a plan/prompt card. Runs fully client-side
 * for now — recordings are mock data and the timer/waveform are local;
 * transcription wiring comes later.
 */

function fmt(totalSeconds: number): string {
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(h)}:${p(m)}:${p(s)}`;
}

export function RecordPage() {
  return <RecordView />;
}

function RecordView() {
  const [phase, setPhase] = useState<"ready" | "recording">("ready");
  const [seconds, setSeconds] = useState(0);
  const [paused, setPaused] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const secondsRef = useRef(0);
  secondsRef.current = seconds;

  useEffect(() => {
    if (phase !== "recording" || paused) return;
    const id = window.setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [phase, paused]);

  const goRecording = useCallback(() => {
    setSeconds(0);
    setPaused(false);
    setPhase("recording");
  }, []);

  const goReady = useCallback(() => {
    setPaused(false);
    setPhase("ready");
  }, []);

  const saveRecording = useCallback(() => {
    setToast("Meeting saved");
    window.setTimeout(() => setToast(null), 1800);
    window.setTimeout(goReady, 550);
  }, [goReady]);

  const recording = phase === "recording";

  return (
    <div
      className={`flex h-dvh flex-col transition-colors duration-500 ${
        recording
          ? "bg-gradient-to-b from-navy-950 via-navy-800 to-harbor-600"
          : "bg-ice"
      }`}
    >
      <div className="relative mx-auto flex h-dvh w-full max-w-md flex-col overflow-hidden">
        {/* ── RECORD SCREEN ──────────────────────────────────────── */}
        <div
          aria-hidden={recording}
          className={`flex h-dvh flex-col transition-all duration-[380ms] ${
            recording ? "-translate-x-3 opacity-0" : "translate-x-0 opacity-100"
          }`}
        >
          {/* Header */}
          <div className="flex shrink-0 items-center justify-between px-6 pt-10">
            <button
              type="button"
              aria-label="Menu"
              className="grid size-[34px] place-items-center text-deep outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-harbor-600"
            >
              <svg
                width="20"
                height="16"
                viewBox="0 0 20 16"
                fill="none"
                aria-hidden
              >
                <path
                  d="M0 1H20M0 8H20M0 15H20"
                  stroke="currentColor"
                  strokeWidth="2"
                />
              </svg>
            </button>
            <span className="font-manrope text-sm font-extrabold tracking-[1.5px] text-deep">
              RECORD
            </span>
            <span className="size-[34px]" aria-hidden />
          </div>

          {/* Prompt text */}
          <p className="shrink-0 px-1.5 pt-7 text-center font-manrope text-xl font-semibold leading-snug text-deep">
            Capture your next
            <br />
            meeting in seconds
          </p>

          {/* Prompt card — fills remaining space, padded above toolbar */}
          <div className="relative min-h-0 flex-1 px-6 pt-7 pb-[120px]">
            <PromptCard />
          </div>
        </div>

        {/* ── RECORDING SCREEN ───────────────────────────────────── */}
        <div
          aria-hidden={!recording}
          className={`absolute inset-0 flex flex-col px-6 pt-10 transition-all duration-[380ms] ${
            recording
              ? "translate-x-0 opacity-100"
              : "pointer-events-none translate-x-3 opacity-0"
          }`}
        >
          {/* Header */}
          <div className="flex shrink-0 items-center gap-3.5">
            <span className="size-[34px] shrink-0" aria-hidden />
            <span className="flex-1 text-center font-manrope text-sm font-extrabold tracking-[1.5px] text-white">
              RECORDING
            </span>
            <span className="size-[34px] shrink-0" aria-hidden />
          </div>

          {/* Prompt */}
          <p className="shrink-0 mx-2.5 mt-9 text-center font-manrope text-[17px] font-medium leading-normal text-white">
            {paused ? (
              <>
                Meeting paused.
                <br />
                Tap resume to continue.
              </>
            ) : (
              <>
                Your meeting is being
                <br />
                transcribed live.
              </>
            )}
          </p>

          {/* Waveform */}
          <div className="flex min-h-0 flex-1 items-center justify-center">
            <LiveWave active={recording} paused={paused} />
          </div>

          {/* Timer */}
          <div className="shrink-0 pb-[120px] text-center font-manrope text-[44px] font-bold leading-none tracking-[1px] tabular-nums text-white">
            {fmt(seconds)}
          </div>
        </div>

        {/* ── SHARED TOOLBAR ─────────────────────────────────────── */}
        <Toolbar
          recording={recording}
          paused={paused}
          onStart={goRecording}
          onStop={saveRecording}
          onPauseToggle={() => setPaused((p) => !p)}
          onNew={goRecording}
        />

        {/* Toast — recording only */}
        {recording && (
          <div
            role="status"
            className={`pointer-events-none absolute bottom-[72px] left-1/2 -translate-x-1/2 whitespace-nowrap rounded-[20px] bg-navy-950 px-[18px] py-2.5 font-manrope text-[13px] font-semibold text-white transition-all duration-300 ${
              toast ? "translate-y-0 opacity-100" : "translate-y-3 opacity-0"
            }`}
          >
            {toast ?? ""}
          </div>
        )}
      </div>
    </div>
  );
}

/* ── Toolbar ─────────────────────────────────────────────────────────────── */

function Toolbar({
  recording,
  paused,
  onStart,
  onStop,
  onPauseToggle,
  onNew,
}: {
  recording: boolean;
  paused: boolean;
  onStart: () => void;
  onStop: () => void;
  onPauseToggle: () => void;
  onNew: () => void;
}) {
  return (
    <div className="absolute inset-x-0 bottom-0 flex shrink-0 flex-col items-center pb-2 pt-4">
      <div className="flex items-center gap-[22px]">
        {
          /* ── Recording state: Pause / Stop / New ──────────────── */
          <>
            {/* Pause / Resume */}
            {recording && (
              <button
                type="button"
                onClick={onPauseToggle}
                aria-label={paused ? "Resume meeting" : "Pause meeting"}
                className={`grid size-[52px] place-items-center rounded-full border text-white outline-none transition-transform active:scale-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${
                  paused
                    ? "border-clay/60 bg-clay/35"
                    : "border-white/[0.22] bg-white/[0.14]"
                }`}
              >
                {paused ? (
                  <svg
                    width="18"
                    height="18"
                    viewBox="0 0 18 18"
                    fill="none"
                    aria-hidden
                  >
                    <path d="M2 1.5L16 9L2 16.5V1.5Z" fill="currentColor" />
                  </svg>
                ) : (
                  <svg
                    width="18"
                    height="18"
                    viewBox="0 0 18 18"
                    fill="none"
                    aria-hidden
                  >
                    <rect
                      x="3"
                      y="2"
                      width="4"
                      height="14"
                      rx="1"
                      fill="currentColor"
                    />
                    <rect
                      x="11"
                      y="2"
                      width="4"
                      height="14"
                      rx="1"
                      fill="currentColor"
                    />
                  </svg>
                )}
              </button>
            )}

            {/* Stop (save) */}
            {recording ? (
              <button
                type="button"
                onClick={onStop}
                aria-label="Save meeting"
                className="grid size-[68px] place-items-center rounded-full bg-white text-navy-950 shadow-[0_12px_22px_-8px_rgba(0,0,0,0.45)] outline-none transition-transform active:scale-90 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white"
              >
                <svg
                  width="22"
                  height="22"
                  viewBox="0 0 22 22"
                  fill="none"
                  aria-hidden
                >
                  <rect
                    x="3"
                    y="3"
                    width="16"
                    height="16"
                    rx="3"
                    fill="currentColor"
                  />
                </svg>
              </button>
            ) : (
              <button
                type="button"
                onClick={onStart}
                aria-label="Start recording"
                className="grid size-[68px] place-items-center rounded-full bg-gradient-to-br from-leaf-500 to-leaf-700 text-white shadow-[0_12px_22px_-8px_rgba(95,138,63,0.55)] outline-none transition-transform active:scale-90 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-leaf-500"
              >
                <svg
                  width="26"
                  height="26"
                  viewBox="0 0 24 24"
                  fill="none"
                  aria-hidden
                >
                  <path
                    d="M12 15.5C13.93 15.5 15.5 13.93 15.5 12V6C15.5 4.07 13.93 2.5 12 2.5C10.07 2.5 8.5 4.07 8.5 6V12C8.5 13.93 10.07 15.5 12 15.5Z"
                    fill="white"
                  />
                  <path
                    d="M18.5 12C18.5 15.31 15.81 18 12.5 18H11.5C8.19 18 5.5 15.31 5.5 12"
                    stroke="white"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                  />
                  <path
                    d="M12 18V21.5"
                    stroke="white"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                  />
                  <path
                    d="M9 21.5H15"
                    stroke="white"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                  />
                </svg>
              </button>
            )}

            {/* New (discard) */}
            {recording && (
              <button
                type="button"
                onClick={onNew}
                aria-label="Discard this meeting and start a new one"
                className="grid size-[52px] place-items-center rounded-full border border-white/[0.22] bg-white/[0.14] text-white outline-none transition-transform active:scale-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 16 16"
                  fill="none"
                  aria-hidden
                >
                  <path
                    d="M8 0V16M0 8H16"
                    stroke="currentColor"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                  />
                </svg>
              </button>
            )}
          </>
        }
      </div>

      {/* Home indicator */}
      <div className="mt-3.5 h-1 w-[120px] rounded-[3px] bg-[#d5dbe0]" />
    </div>
  );
}

/* ── Prompt Card ─────────────────────────────────────────────────────────── */

const CHAR_LIMIT = 100;
const SEED_TEXT =
  "Sprint planning \u2014 review last week\u2019s backlog, estimate new tickets, assign owners for the upcoming release.";

const RING_CIRCUMFERENCE = 75.4;

function PromptCard() {
  const [value, setValue] = useState(SEED_TEXT);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const len = value.length;
  const over = len > CHAR_LIMIT;
  const ratio = Math.min(len / CHAR_LIMIT, 1);
  const ringOffset = RING_CIRCUMFERENCE * (1 - ratio);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.max(150, el.scrollHeight)}px`;
  }, [value]);

  return (
    <div
      className={`flex h-full flex-col rounded-[20px] border-[3px] border-border-idle bg-card p-5 pb-[20px] transition-colors duration-200 ${
        over ? "border-rec-red shadow-[0_0_0_3px_rgba(193,73,61,0.08)]" : ""
      }`}
    >
      <span className="mb-2.5 font-manrope text-sm font-bold text-label">
        Meeting context
      </span>

      <textarea
        ref={textareaRef}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="What's this meeting about?"
        aria-label="Meeting context"
        className="min-h-[150px] w-full flex-1 resize-none border-none bg-transparent font-sans text-[22px] leading-[1.45] text-deep outline-none placeholder:text-[#c9c2b8]"
      />

      <div className="mt-3.5 flex items-center justify-end gap-2">
        <span
          className={`font-manrope text-[17px] font-bold ${over ? "text-rec-red" : "text-dim"}`}
        >
          <span className={over ? "text-rec-red" : "text-dim"}>{len}</span>
          <span className="text-dim"> / {CHAR_LIMIT}</span>
        </span>

        <div className="relative size-[30px]">
          <svg
            width="30"
            height="30"
            viewBox="0 0 30 30"
            className="rotate-[-90deg]"
            aria-hidden
          >
            <circle
              cx="15"
              cy="15"
              r="12"
              fill="none"
              stroke="var(--color-border-idle)"
              strokeWidth="3"
            />
            <circle
              cx="15"
              cy="15"
              r="12"
              fill="none"
              stroke={over ? "var(--color-rec-red)" : "#c9c2b8"}
              strokeWidth="3"
              strokeLinecap="round"
              strokeDasharray={RING_CIRCUMFERENCE}
              strokeDashoffset={ringOffset}
              className="transition-[stroke-dashoffset,stroke] duration-150"
            />
          </svg>
        </div>
      </div>
    </div>
  );
}

/* ── Recording sub-components ────────────────────────────────────────────── */

const BAR_COUNT = 42;

function LiveWave({ active, paused }: { active: boolean; paused: boolean }) {
  const [heights, setHeights] = useState<number[]>(() =>
    Array(BAR_COUNT).fill(8),
  );
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    if (!active || paused || reducedMotion) {
      setHeights(Array(BAR_COUNT).fill(8));
      return;
    }
    const id = window.setInterval(() => {
      setHeights(() =>
        Array.from({ length: BAR_COUNT }, () => 6 + Math.random() * 62),
      );
    }, 120);
    return () => window.clearInterval(id);
  }, [active, paused, reducedMotion]);

  return (
    <div className="flex h-[70px] items-center gap-[3px]" aria-hidden>
      {heights.map((h, i) => (
        <span
          key={i}
          className="block w-[3px] rounded-[3px] bg-white/85 transition-[height] duration-100"
          style={{ height: `${h}px` }}
        />
      ))}
    </div>
  );
}

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduced(query.matches);
    const onChange = (e: MediaQueryListEvent) => setReduced(e.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);
  return reduced;
}
