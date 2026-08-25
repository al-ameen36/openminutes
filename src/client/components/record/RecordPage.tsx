import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  FolderOpen,
  Mic,
  Pause,
  Play,
  Plus,
  Square,
  Upload,
  X,
} from "lucide-react";
import { useAuth } from "~/client/auth/session";
import { OmMark } from "~/client/components/ui/OmMark";
import { UserMenu } from "~/client/components/ui/UserMenu";
import { PartPicker } from "~/client/components/upload/PartPicker";

function fmt(totalSeconds: number): string {
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(h)}:${p(m)}:${p(s)}`;
}

export function RecordPage({ maxUploadBytes }: { maxUploadBytes: number }) {
  return <RecordView maxUploadBytes={maxUploadBytes} />;
}

function RecordView({ maxUploadBytes }: { maxUploadBytes: number }) {
  const navigate = useNavigate();
  const [phase, setPhase] = useState<"ready" | "recording" | "uploading">(
    "ready",
  );
  const [seconds, setSeconds] = useState(0);
  const [paused, setPaused] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const auth = useAuth();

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

  const goUpload = useCallback(() => {
    setPhase("uploading");
  }, []);

  const goWorkspaces = useCallback(() => {
    navigate({ to: "/workspaces" });
  }, [navigate]);

  const saveRecording = useCallback(() => {
    setToast("Meeting saved");
    window.setTimeout(() => setToast(null), 1800);
    window.setTimeout(goReady, 550);
  }, [goReady]);

  const recording = phase === "recording";
  const uploading = phase === "uploading";

  return (
    <div className="relative flex h-dvh flex-col overflow-hidden bg-[#090A0F] font-sans text-slate-100 selection:bg-rose-500/30 selection:text-rose-200">
      {/* Ambient Glows */}
      <div
        className="pointer-events-none absolute -left-32 -top-32 h-[500px] w-[500px] rounded-full bg-rose-600/15 blur-[120px]"
        aria-hidden
      />
      <div
        className="pointer-events-none absolute -right-32 top-1/3 h-[500px] w-[500px] rounded-full bg-indigo-600/10 blur-[140px]"
        aria-hidden
      />

      {/* Noise Texture */}
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.035] mix-blend-overlay"
        style={{
          backgroundImage: `url("data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='noiseFilter'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.8' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23noiseFilter)'/%3E%3C/svg%3E")`,
        }}
        aria-hidden
      />

      <div className="relative mx-auto flex h-dvh w-full max-w-md flex-col overflow-hidden px-4 sm:px-6">
        {/* ── READY SCREEN ────────────────────────────────────────── */}
        <div
          aria-hidden={recording || uploading}
          className={`flex h-dvh flex-col transition-all duration-500 ease-out ${
            recording || uploading
              ? "-translate-x-4 opacity-0 pointer-events-none scale-95"
              : "translate-x-0 opacity-100 scale-100"
          }`}
        >
          {/* Header */}
          <header className="flex shrink-0 items-center justify-between pt-8 pb-4">
            <div className="flex items-center gap-3">
              <div className="relative grid size-9 place-items-center rounded-xl bg-gradient-to-b from-white/10 to-white/5 p-px shadow-inner backdrop-blur-md">
                <OmMark className="size-5 text-white" />
              </div>
              <span className="font-manrope text-[15px] font-extrabold tracking-tight text-white">
                OpenMinutes
              </span>
            </div>
            <UserMenu
              email={auth.status === "signed-in" ? auth.user.email : null}
              avatarUrl={
                auth.status === "signed-in" ? auth.user.avatarUrl : null
              }
              signedIn={auth.status === "signed-in"}
            />
          </header>

          {/* Prompt Header */}
          <div className="shrink-0 pt-6 pb-4 text-center">
            <h1 className="font-manrope text-[28px] font-black leading-tight tracking-tight text-white">
              Capture your next <br />
              <span className="bg-gradient-to-r from-white via-slate-200 to-slate-400 bg-clip-text text-transparent">
                session in real-time.
              </span>
            </h1>
          </div>

          {/* Goal card */}
          <div className="relative min-h-0 flex-1 pt-4 pb-[130px]">
            <GoalCard />
          </div>
        </div>

        {/* ── RECORDING SCREEN ───────────────────────────────────── */}
        <div
          aria-hidden={!recording}
          className={`absolute inset-0 flex flex-col px-4 sm:px-6 pt-8 transition-all duration-500 ease-out ${
            recording
              ? "translate-x-0 opacity-100 scale-100"
              : "pointer-events-none translate-x-4 opacity-0 scale-95"
          }`}
        >
          {/* Status Bar */}
          <div className="flex shrink-0 items-center justify-between">
            <span className="size-9" />
            <div className="inline-flex items-center gap-2 rounded-full border border-rose-500/20 bg-rose-500/10 px-3 py-1 backdrop-blur-md">
              <span className="size-2 rounded-full bg-rose-500 animate-pulse shadow-[0_0_8px_rgba(244,63,94,0.8)]" />
              <span className="font-manrope text-[11px] font-extrabold tracking-widest text-rose-300 uppercase">
                {paused ? "PAUSED" : "RECORDING"}
              </span>
            </div>
            <span className="size-9" />
          </div>

          {/* Live Status Message */}
          <div className="shrink-0 mt-6 text-center">
            <p className="font-manrope text-[15px] font-medium leading-relaxed text-slate-300">
              {paused ? (
                <>
                  Recording paused. <br />
                  Tap <span className="font-bold text-white">resume</span> to
                  continue transcribing.
                </>
              ) : (
                <>
                  Your meeting is being <br />
                  <span className="font-bold text-white">
                    transcribed live with AI.
                  </span>
                </>
              )}
            </p>
          </div>

          {/* Waveform Visualizer */}
          <div className="flex shrink-0 mt-4 items-center justify-center py-4">
            <LiveWave active={recording} paused={paused} />
          </div>

          {/* Interactive Agenda/Tasks */}
          <div className="min-h-0 flex-1 overflow-y-auto py-2 scrollbar-none">
            <TaskCards />
          </div>

          {/* Timer Readout */}
          <div className="shrink-0 pb-[130px] pt-4 text-center font-manrope text-[48px] font-black tracking-tight tabular-nums text-white drop-shadow-[0_0_20px_rgba(255,255,255,0.15)]">
            {fmt(seconds)}
          </div>
        </div>

        {/* ── UPLOAD SCREEN ───────────────────────────────────────── */}
        <div
          aria-hidden={!uploading}
          className={`absolute inset-0 flex flex-col px-4 sm:px-6 pt-8 transition-all duration-500 ease-out ${
            uploading
              ? "translate-x-0 opacity-100 scale-100"
              : "pointer-events-none translate-x-4 opacity-0 scale-95"
          }`}
        >
          {/* Top Bar */}
          <div className="flex shrink-0 items-center justify-between">
            <button
              type="button"
              onClick={goReady}
              aria-label="Back to record"
              className="grid size-9 shrink-0 place-items-center rounded-xl border border-white/10 bg-white/[0.05] text-slate-300 shadow-sm transition-all hover:bg-white/10 hover:text-white active:scale-95"
            >
              <ArrowLeft className="size-4" />
            </button>
            <span className="font-manrope text-xs font-extrabold tracking-widest text-slate-400 uppercase">
              UPLOAD AUDIO
            </span>
            <span className="size-9" />
          </div>

          {/* Uploader Box */}
          <div className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto pb-[120px] pt-6">
            <PartPicker
              maxBytes={maxUploadBytes}
              onSubmitted={(jobId) =>
                navigate({ to: "/workspace/$jobId", params: { jobId } })
              }
            />
          </div>
        </div>

        {/* ── FLOATING TOOLBAR ─────────────────────────────────────── */}
        {!uploading && (
          <Toolbar
            recording={recording}
            paused={paused}
            onStart={goRecording}
            onStop={saveRecording}
            onPauseToggle={() => setPaused((p) => !p)}
            onNew={goRecording}
            onUpload={goUpload}
            onWorkspaces={goWorkspaces}
          />
        )}

        {/* Toast Notification */}
        {recording && (
          <div
            role="status"
            className={`pointer-events-none absolute bottom-[100px] left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full border border-white/10 bg-slate-900/90 px-5 py-2.5 font-manrope text-[13px] font-bold text-white shadow-2xl backdrop-blur-md transition-all duration-300 ${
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

/* ── Floating Control Toolbar ────────────────────────────────────────────── */

function Toolbar({
  recording,
  paused,
  onStart,
  onStop,
  onPauseToggle,
  onNew,
  onUpload,
  onWorkspaces,
}: {
  recording: boolean;
  paused: boolean;
  onStart: () => void;
  onStop: () => void;
  onPauseToggle: () => void;
  onNew: () => void;
  onUpload: () => void;
  onWorkspaces: () => void;
}) {
  const [popupOpen, setPopupOpen] = useState(false);

  useEffect(() => {
    if (recording) setPopupOpen(false);
  }, [recording]);

  const handleStart = useCallback(() => {
    setPopupOpen(false);
    onStart();
  }, [onStart]);

  const handleUpload = useCallback(() => {
    setPopupOpen(false);
    onUpload();
  }, [onUpload]);

  const handleWorkspaces = useCallback(() => {
    setPopupOpen(false);
    onWorkspaces();
  }, [onWorkspaces]);

  const subFabBtn =
    "grid size-12 place-items-center rounded-2xl border border-white/15 bg-slate-900/80 text-slate-200 shadow-xl backdrop-blur-xl outline-none transition-all duration-300 active:scale-90 hover:border-white/30 hover:bg-slate-800 hover:text-white";

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 flex shrink-0 flex-col items-center pb-6 pt-12">
      <div className="pointer-events-auto flex items-center gap-5">
        {recording && (
          <button
            type="button"
            onClick={onPauseToggle}
            aria-label={paused ? "Resume meeting" : "Pause meeting"}
            className={`grid size-12 place-items-center rounded-2xl border text-white shadow-xl backdrop-blur-md outline-none transition-all duration-300 active:scale-90 ${
              paused
                ? "border-amber-500/50 bg-amber-500/20 text-amber-300 hover:bg-amber-500/30"
                : "border-white/10 bg-white/[0.05] text-slate-300 hover:border-white/20 hover:bg-white/10"
            }`}
          >
            {paused ? (
              <Play className="size-5 fill-current" />
            ) : (
              <Pause className="size-5 fill-current" />
            )}
          </button>
        )}

        {recording ? (
          <button
            type="button"
            onClick={onStop}
            aria-label="Save meeting"
            className="grid size-16 place-items-center rounded-2xl bg-gradient-to-b from-rose-500 to-rose-600 text-white shadow-[0_0_30px_rgba(244,63,94,0.5)] outline-none transition-all duration-300 active:scale-90 hover:scale-105"
          >
            <Square className="size-6 fill-current" />
          </button>
        ) : (
          /* Ready state: Main FAB Trigger */
          <div className="flex flex-col items-center gap-4">
            {/* Popout menu items */}
            <div
              className={`flex items-center gap-3 transition-all duration-300 ease-out ${
                popupOpen
                  ? "translate-y-0 scale-100 opacity-100"
                  : "pointer-events-none translate-y-4 scale-75 opacity-0"
              }`}
            >
              <button
                type="button"
                onClick={handleUpload}
                aria-label="Upload a recording"
                title="Upload audio file"
                className={subFabBtn}
              >
                <Upload className="size-5" />
              </button>
              <button
                type="button"
                onClick={handleWorkspaces}
                aria-label="Go to workspaces"
                title="View workspaces"
                className={subFabBtn}
              >
                <FolderOpen className="size-5" />
              </button>
              <button
                type="button"
                onClick={handleStart}
                aria-label="Start recording"
                title="Start live recording"
                className={subFabBtn}
              >
                <Mic className="size-5 text-rose-400" />
              </button>
            </div>

            {/* Central Toggle Action */}
            <button
              type="button"
              onClick={() => setPopupOpen((v) => !v)}
              aria-label={popupOpen ? "Close actions" : "Open actions"}
              aria-expanded={popupOpen}
              className="relative z-10 grid size-16 place-items-center rounded-2xl bg-gradient-to-b from-rose-500 to-rose-600 text-white shadow-[0_0_30px_rgba(244,63,94,0.4)] outline-none transition-all duration-300 active:scale-90 hover:scale-105"
            >
              <Plus
                className="size-7 transition-transform duration-300"
                strokeWidth={2.5}
                style={{
                  transform: popupOpen ? "rotate(45deg)" : "rotate(0deg)",
                }}
              />
            </button>
          </div>
        )}

        {recording && (
          <button
            type="button"
            onClick={onNew}
            aria-label="Discard this meeting and start a new one"
            className="grid size-12 place-items-center rounded-2xl border border-white/10 bg-white/[0.05] text-slate-300 shadow-xl backdrop-blur-md outline-none transition-all duration-300 active:scale-90 hover:border-white/20 hover:bg-white/10 hover:text-white"
          >
            <Plus className="size-5" strokeWidth={2.5} />
          </button>
        )}
      </div>
    </div>
  );
}

/* ── Goal Card Component ─────────────────────────────────────────────────── */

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
      className={`flex h-full flex-col rounded-3xl border bg-white/[0.03] p-6 backdrop-blur-xl transition-all duration-300 ${
        over
          ? "border-rose-500/80 ring-2 ring-rose-500/20"
          : "border-white/10 focus-within:border-white/25 focus-within:bg-white/[0.05]"
      }`}
    >
      <span className="mb-3 font-manrope text-[11px] font-extrabold uppercase tracking-widest text-slate-400">
        Objective / Context Goal
      </span>

      <textarea
        ref={textareaRef}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="e.g. Decide on Q3 roadmap, unblock the design team..."
        aria-label="Meeting goal"
        className="min-h-[120px] w-full flex-1 resize-none border-none bg-transparent font-sans text-[18px] font-semibold leading-relaxed text-white outline-none placeholder:text-slate-600"
      />

      <div className="mt-4 flex items-center justify-end gap-2.5 pt-3 border-t border-white/5">
        <span
          className={`font-manrope text-[14px] font-bold ${over ? "text-rose-400" : "text-slate-400"}`}
        >
          <span
            className={over ? "text-rose-400 font-extrabold" : "text-white"}
          >
            {len}
          </span>
          <span className="text-slate-600"> / {CHAR_LIMIT}</span>
        </span>

        <div className="relative size-6">
          <svg
            width="24"
            height="24"
            viewBox="0 0 30 30"
            className="rotate-[-90deg]"
            aria-hidden
          >
            <circle
              cx="15"
              cy="15"
              r="12"
              fill="none"
              stroke="rgba(255,255,255,0.1)"
              strokeWidth="3.5"
            />
            <circle
              cx="15"
              cy="15"
              r="12"
              fill="none"
              stroke={over ? "#f43f5e" : "#f43f5e"}
              strokeWidth="3.5"
              strokeLinecap="round"
              strokeDasharray={RING_CIRCUMFERENCE}
              strokeDashoffset={ringOffset}
              className="transition-[stroke-dashoffset,stroke] duration-200"
            />
          </svg>
        </div>
      </div>
    </div>
  );
}

/* ── Interactive Task Cards ──────────────────────────────────────────────── */

type Task = {
  title: string;
  note: string;
  badge: string;
};

const TASKS: Task[] = [
  {
    title: "Create Dashboard Wireframe",
    note: "Client wants more whitespace in the left sidebar.",
    badge: "High Priority",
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
      className="flex h-full flex-col gap-3"
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
    >
      {/* Header controls */}
      <div className="flex items-center justify-between px-1">
        <button
          type="button"
          onClick={prev}
          disabled={current === 0}
          aria-label="Previous task"
          className="grid size-7 place-items-center rounded-lg border border-white/10 bg-white/[0.05] text-slate-300 transition-all hover:bg-white/10 hover:text-white disabled:opacity-0"
        >
          <ChevronLeft className="size-4" />
        </button>

        <span className="font-manrope text-[11px] font-bold uppercase tracking-wider text-slate-400">
          AGENDA ITEM {current + 1} OF {TASKS.length}
        </span>

        <button
          type="button"
          onClick={next}
          disabled={current === TASKS.length - 1}
          aria-label="Next task"
          className="grid size-7 place-items-center rounded-lg border border-white/10 bg-white/[0.05] text-slate-300 transition-all hover:bg-white/10 hover:text-white disabled:opacity-0"
        >
          <ChevronRight className="size-4" />
        </button>
      </div>

      {/* Agenda Card */}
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
      className={`flex flex-col rounded-3xl border p-5 backdrop-blur-xl transition-all duration-300 ${
        checked
          ? "border-indigo-500/40 bg-indigo-500/10"
          : skipped
            ? "border-white/5 bg-white/[0.02] opacity-60"
            : "border-white/10 bg-white/[0.03]"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span
          className={`inline-flex rounded-full px-2.5 py-0.5 font-manrope text-[10px] font-bold tracking-wider uppercase border ${
            checked
              ? "border-indigo-500/30 bg-indigo-500/20 text-indigo-300"
              : skipped
                ? "border-white/10 bg-white/5 text-slate-400"
                : "border-rose-500/30 bg-rose-500/10 text-rose-300"
          }`}
        >
          {checked ? "Completed" : skipped ? "Skipped" : task.badge}
        </span>
      </div>

      <h3
        className={`mt-3 font-manrope text-[16px] font-extrabold transition-colors ${
          checked || skipped ? "text-slate-400 line-through" : "text-white"
        }`}
      >
        {task.title}
      </h3>

      <p className="mt-1 text-[13px] font-medium leading-relaxed text-slate-400">
        {task.note}
      </p>

      {/* Action triggers */}
      <div className="mt-4 flex items-center justify-end gap-2 pt-2">
        <button
          type="button"
          onClick={onSkip}
          aria-label="Skip task"
          className="grid size-9 place-items-center rounded-xl border border-white/10 bg-white/5 text-slate-400 transition-all hover:bg-white/10 hover:text-white active:scale-95"
        >
          <X className="size-4" strokeWidth={2.2} />
        </button>

        <button
          type="button"
          onClick={onCheck}
          aria-label={checked ? "Uncheck task" : "Mark task as done"}
          className={`grid size-9 place-items-center rounded-xl transition-all active:scale-95 ${
            checked
              ? "bg-indigo-600 text-white shadow-lg hover:bg-indigo-500"
              : "border border-white/10 bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white"
          }`}
        >
          <Check className="size-4" strokeWidth={2.2} />
        </button>
      </div>
    </div>
  );
}

/* ── Live Waveform Animation ─────────────────────────────────────────────── */

const BAR_COUNT = 38;

function LiveWave({ active, paused }: { active: boolean; paused: boolean }) {
  const [heights, setHeights] = useState<number[]>(() =>
    Array(BAR_COUNT).fill(6),
  );
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    if (!active || paused || reducedMotion) {
      setHeights(Array(BAR_COUNT).fill(6));
      return;
    }
    const id = window.setInterval(() => {
      setHeights(() =>
        Array.from({ length: BAR_COUNT }, () => 6 + Math.random() * 54),
      );
    }, 110);
    return () => window.clearInterval(id);
  }, [active, paused, reducedMotion]);

  return (
    <div className="flex h-[64px] items-center gap-1" aria-hidden>
      {heights.map((h, i) => (
        <span
          key={i}
          className="block w-[3px] rounded-full bg-rose-500/80 transition-[height] duration-100 shadow-[0_0_8px_rgba(244,63,94,0.5)]"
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
