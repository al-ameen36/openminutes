import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Voice-recorder interface with a goal input and meeting checklist.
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
          ? "bg-gradient-to-br from-[#f6f7f6] via-[#f0f2f1] to-[#e8ebe9]"
          : "bg-ice"
      }`}
    >
      <div className="relative mx-auto flex h-dvh w-full max-w-md flex-col overflow-hidden">
        {/* ── RECORD SCREEN ──────────────────────────────────────── */}
        <div
          aria-hidden={recording}
          className={`flex h-dvh flex-col transition-all duration-[380ms] ease-out ${
            recording
              ? "-translate-x-4 opacity-0 pointer-events-none"
              : "translate-x-0 opacity-100"
          }`}
        >
          {/* Header */}
          <div className="flex shrink-0 items-center justify-between px-6 pt-10">
            <button
              type="button"
              aria-label="Menu"
              className="grid size-9 place-items-center rounded-xl text-deep transition-transform active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-harbor-600 hover:bg-black/5"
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
                  strokeWidth="2.2"
                  strokeLinecap="round"
                />
              </svg>
            </button>
            <span className="font-manrope text-xs font-black tracking-[2px] text-deep uppercase">
              RECORD
            </span>
            <span className="size-9" aria-hidden />
          </div>

          {/* Prompt text */}
          <p className="shrink-0 px-1.5 pt-7 text-center font-manrope text-2xl font-extrabold tracking-tight leading-snug text-deep">
            Capture your next
            <br />
            meeting in seconds
          </p>

          {/* Goal card — fills remaining space, padded above toolbar */}
          <div className="relative min-h-0 flex-1 px-6 pt-7 pb-[120px]">
            <GoalCard />
          </div>
        </div>

        {/* ── RECORDING SCREEN ───────────────────────────────────── */}
        <div
          aria-hidden={!recording}
          className={`absolute inset-0 flex flex-col px-6 pt-10 transition-all duration-[380ms] ease-out ${
            recording
              ? "translate-x-0 opacity-100"
              : "pointer-events-none translate-x-4 opacity-0"
          }`}
        >
          {/* Header */}
          <div className="flex shrink-0 items-center justify-between">
            <span className="size-9 shrink-0" aria-hidden />
            <span className="font-manrope text-xs font-black tracking-[2px] text-[#16181a] uppercase">
              RECORDING
            </span>
            <span className="size-9 shrink-0" aria-hidden />
          </div>

          {/* Prompt */}
          <p className="shrink-0 mx-2.5 mt-8 text-center font-manrope text-[16px] font-medium leading-relaxed text-[#2c3036]">
            {paused ? (
              <>
                Meeting paused.
                <br />
                Tap <span className="font-bold text-[#16181a]">resume</span> to
                continue.
              </>
            ) : (
              <>
                Your meeting is being
                <br />
                <span className="font-bold text-[#16181a]">
                  transcribed live.
                </span>
              </>
            )}
          </p>

          {/* Waveform */}
          <div className="flex shrink-0 items-center justify-center py-5">
            <LiveWave active={recording} paused={paused} />
          </div>

          {/* Task cards — scrollable, fills remaining space */}
          <div className="min-h-0 flex-1 overflow-y-auto pr-0.5">
            <TaskCards />
          </div>

          {/* Timer */}
          <div className="shrink-0 pb-[120px] pt-4 text-center font-manrope text-[46px] font-black tracking-tight tabular-nums text-[#16181a]">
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
            className={`pointer-events-none absolute bottom-[76px] left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-[#16181a] px-5 py-2.5 font-manrope text-[13px] font-bold text-white shadow-xl transition-all duration-300 ${
              toast
                ? "translate-y-0 opacity-100 scale-100"
                : "translate-y-2 opacity-0 scale-95"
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
    <div className="pointer-events-none absolute inset-x-0 bottom-0 flex shrink-0 flex-col items-center pb-3 pt-12 bg-gradient-to-t from-[#e8ebe9] via-[#e8ebe9]/90 to-transparent">
      <div className="pointer-events-auto flex items-center gap-[22px]">
        {recording && (
          <button
            type="button"
            onClick={onPauseToggle}
            aria-label={paused ? "Resume meeting" : "Pause meeting"}
            className={`grid size-[52px] place-items-center rounded-full border text-white shadow-md outline-none transition-all active:scale-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${
              paused
                ? "border-clay/80 bg-clay/70 backdrop-blur-sm"
                : "border-slate-800/40 bg-slate-900/80 backdrop-blur-md hover:bg-slate-900"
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

        {recording ? (
          <button
            type="button"
            onClick={onStop}
            aria-label="Save meeting"
            className="grid size-[68px] place-items-center rounded-full bg-[#16181a] text-white shadow-[0_12px_24px_-6px_rgba(0,0,0,0.4)] outline-none transition-all active:scale-90 hover:scale-[1.03] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-slate-900"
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
            className="grid size-[72px] place-items-center rounded-full bg-gradient-to-br from-leaf-500 to-leaf-700 text-white shadow-[0_14px_28px_-6px_rgba(95,138,63,0.5)] outline-none transition-all active:scale-90 hover:scale-[1.04] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-leaf-500"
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
                strokeWidth="1.8"
                strokeLinecap="round"
              />
              <path
                d="M12 18V21.5"
                stroke="white"
                strokeWidth="1.8"
                strokeLinecap="round"
              />
              <path
                d="M9 21.5H15"
                stroke="white"
                strokeWidth="1.8"
                strokeLinecap="round"
              />
            </svg>
          </button>
        )}

        {recording && (
          <button
            type="button"
            onClick={onNew}
            aria-label="Discard this meeting and start a new one"
            className="grid size-[52px] place-items-center rounded-full border border-slate-800/40 bg-slate-900/80 text-white shadow-md backdrop-blur-md outline-none transition-all active:scale-90 hover:bg-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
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
      </div>

      {/* Home indicator */}
      <div className="mt-4 h-1 w-[120px] rounded-full bg-[#16181a]/25" />
    </div>
  );
}

/* ── Goal Card ───────────────────────────────────────────────────────────── */

const CHAR_LIMIT = 200;
const SEED_TEXT =
  "Sprint planning \u2014 review last week\u2019s backlog, estimate new tickets, assign owners for the upcoming release.";
const RING_CIRCUMFERENCE = 75.4;

function GoalCard() {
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
    el.style.height = `${Math.max(120, el.scrollHeight)}px`;
  }, [value]);

  return (
    <div
      className={`flex h-full flex-col rounded-2xl border bg-white p-5 shadow-[0_4px_20px_-4px_rgba(0,0,0,0.06)] transition-all duration-200 ${
        over
          ? "border-rec-red ring-2 ring-rec-red/20"
          : "border-slate-300/80 focus-within:border-deep focus-within:ring-2 focus-within:ring-deep/5"
      }`}
    >
      <span className="mb-2.5 font-manrope text-xs font-bold uppercase tracking-wider text-[#4a5056]">
        What do you want to get out of this meeting?
      </span>

      <textarea
        ref={textareaRef}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="e.g. Decide on Q3 roadmap, unblock the design team..."
        aria-label="Meeting goal"
        className="min-h-[120px] w-full flex-1 resize-none border-none bg-transparent font-sans text-[20px] font-medium leading-relaxed text-deep outline-none placeholder:text-[#9ea4aa]"
      />

      <div className="mt-3.5 flex items-center justify-end gap-2 pt-2 border-t border-slate-200/80">
        <span
          className={`font-manrope text-[15px] font-extrabold ${over ? "text-rec-red" : "text-[#4a5056]"}`}
        >
          <span className={over ? "text-rec-red" : "text-[#2c3036]"}>
            {len}
          </span>
          <span className="text-[#8b9096]"> / {CHAR_LIMIT}</span>
        </span>

        <div className="relative size-[26px]">
          <svg
            width="26"
            height="26"
            viewBox="0 0 30 30"
            className="rotate-[-90deg]"
            aria-hidden
          >
            <circle
              cx="15"
              cy="15"
              r="12"
              fill="none"
              stroke="#e2e8f0"
              strokeWidth="3.5"
            />
            <circle
              cx="15"
              cy="15"
              r="12"
              fill="none"
              stroke={over ? "var(--color-rec-red)" : "#4a5056"}
              strokeWidth="3.5"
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

/* ── Task Cards ──────────────────────────────────────────────────────────── */

type Task = {
  title: string;
  note: string;
  badge: string;
};

const TASKS: Task[] = [
  {
    title: "Create Dashboard Wireframe",
    note: "Client wants more whitespace in the left sidebar.",
    badge: "High",
  },
  {
    title: "Review API Integration",
    note: "Check rate limiting and auth token refresh flow.",
    badge: "Medium",
  },
  {
    title: "Update Onboarding Copy",
    note: "Align tone with the new brand guidelines.",
    badge: "Low",
  },
];

const NAV_SVG = "M15 12L5 12M5 12L9 8M5 12L9 16";

function TaskCards() {
  const [current, setCurrent] = useState(0);
  const [checked, setChecked] = useState<Set<number>>(() => new Set());
  const [skipped, setSkipped] = useState<Set<number>>(() => new Set());

  const check = useCallback((i: number) => {
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });
    setCurrent((c) => Math.min(c + 1, TASKS.length - 1));
  }, []);

  const skip = useCallback((i: number) => {
    setSkipped((prev) => {
      const next = new Set(prev);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });
    setCurrent((c) => Math.min(c + 1, TASKS.length - 1));
  }, []);

  const prev = useCallback(() => setCurrent((c) => Math.max(c - 1, 0)), []);
  const next = useCallback(
    () => setCurrent((c) => Math.min(c + 1, TASKS.length - 1)),
    [],
  );

  const touchRef = useRef<number | null>(null);

  const onTouchStart = useCallback((e: React.TouchEvent) => {
    touchRef.current = e.touches[0].clientX;
  }, []);

  const onTouchEnd = useCallback(
    (e: React.TouchEvent) => {
      if (touchRef.current === null) return;
      const dx = e.changedTouches[0].clientX - touchRef.current;
      touchRef.current = null;
      if (dx > 50) prev();
      else if (dx < -50) next();
    },
    [prev, next],
  );

  return (
    <div
      className="flex h-full flex-col gap-3 px-1"
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
    >
      {/* Navigation arrows */}
      <div className="flex items-center justify-between px-1">
        <button
          type="button"
          onClick={prev}
          disabled={current === 0}
          aria-label="Previous task"
          className="grid size-8 place-items-center rounded-full border border-slate-300 bg-white text-slate-700 shadow-sm transition-all hover:bg-slate-50 hover:text-black active:scale-95 disabled:invisible disabled:opacity-0"
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 20 20"
            fill="none"
            aria-hidden
          >
            <path
              d={NAV_SVG}
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>

        <span className="text-xs font-bold tracking-wide text-[#4a5056]">
          {current + 1} / {TASKS.length}
        </span>

        <button
          type="button"
          onClick={next}
          disabled={current === TASKS.length - 1}
          aria-label="Next task"
          className="grid size-8 place-items-center rounded-full border border-slate-300 bg-white text-slate-700 shadow-sm transition-all hover:bg-slate-50 hover:text-black active:scale-95 disabled:invisible disabled:opacity-0"
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 20 20"
            fill="none"
            aria-hidden
          >
            <path
              d={NAV_SVG}
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              transform="rotate(180 10 10)"
            />
          </svg>
        </button>
      </div>

      {/* Card */}
      <TaskCard
        key={current}
        task={TASKS[current]}
        checked={checked.has(current)}
        skipped={skipped.has(current)}
        onCheck={() => check(current)}
        onSkip={() => skip(current)}
      />
    </div>
  );
}

function TaskCard({
  task,
  checked,
  skipped,
  onCheck,
  onSkip,
}: {
  task: Task;
  checked: boolean;
  skipped: boolean;
  onCheck: () => void;
  onSkip: () => void;
}) {
  return (
    <div
      className={`flex flex-col rounded-[22px] border p-5 shadow-[0_4px_20px_-4px_rgba(0,0,0,0.06)] transition-all duration-200 ${
        checked
          ? "border-[#0fae7c]/40 bg-[#e3fbf3]"
          : skipped
            ? "border-slate-200 bg-white/60 opacity-60"
            : "border-slate-300/80 bg-white"
      }`}
    >
      {/* Badge */}
      <span
        className={`mb-3 inline-flex w-fit rounded-full px-3 py-0.5 font-manrope text-[11px] font-black tracking-wide uppercase transition-colors ${
          checked
            ? "bg-[#0fae7c]/20 text-[#097352]"
            : skipped
              ? "bg-slate-200 text-[#5a6066]"
              : "bg-[#fde3e2] text-[#b9382b]"
        }`}
      >
        {checked ? "Done" : skipped ? "Skipped" : task.badge}
      </span>

      {/* Title */}
      <h3
        className={`mb-1 font-manrope text-[17px] font-extrabold transition-colors ${
          checked || skipped ? "text-[#8b9096] line-through" : "text-[#16181a]"
        }`}
      >
        {task.title}
      </h3>

      {/* Note */}
      <p
        className={`text-[13px] font-medium leading-relaxed transition-colors ${
          skipped ? "text-[#9ea4aa]" : "text-[#4a5056]"
        }`}
      >
        {task.note}
      </p>

      {/* Actions */}
      <div className="mt-5 flex items-center justify-end gap-2.5">
        <button
          type="button"
          onClick={onSkip}
          aria-label="Skip task"
          className="grid size-10 place-items-center rounded-full border border-slate-300 bg-white text-slate-700 shadow-sm transition-all hover:border-slate-400 hover:bg-slate-50 hover:text-slate-900 active:scale-95"
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 18 18"
            fill="none"
            aria-hidden
          >
            <path
              d="M4 4L14 14M14 4L4 14"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
          </svg>
        </button>

        <button
          type="button"
          onClick={onCheck}
          aria-label={checked ? "Uncheck task" : "Mark task as done"}
          className={`grid size-10 place-items-center rounded-full transition-all active:scale-95 ${
            checked
              ? "bg-[#0fae7c] text-white shadow-md"
              : "border border-slate-300 bg-white text-slate-700 shadow-sm hover:border-slate-400 hover:bg-slate-50 hover:text-slate-900"
          }`}
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 18 18"
            fill="none"
            aria-hidden
          >
            <path
              d="M3.5 9.5L7 13L14.5 5.5"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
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
          className="block w-[3px] rounded-full bg-[#16181a] transition-[height] duration-100"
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
