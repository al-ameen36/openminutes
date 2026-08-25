import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Mic,
  Pause,
  Play,
  Plus,
  Square,
  Upload,
  X,
} from 'lucide-react';
import { useAuth } from '~/client/auth/session';
import { UserMenu } from '~/client/components/ui/UserMenu';
import { PartPicker } from '~/client/components/upload/PartPicker';

/* ── Brand mark ──────────────────────────────────────────────────────────── */

function OmMark({ className = 'size-6' }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" fill="none" className={className} aria-hidden>
      <rect width="32" height="32" rx="8" fill="#11131a" />
      <path
        d="M8 22 V11 l8 9 8-9 v11"
        stroke="#e9ab44"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function fmt(totalSeconds: number): string {
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(h)}:${p(m)}:${p(s)}`;
}

export function RecordPage({ maxUploadBytes }: { maxUploadBytes: number }) {
  return <RecordView maxUploadBytes={maxUploadBytes} />;
}

function RecordView({ maxUploadBytes }: { maxUploadBytes: number }) {
  const navigate = useNavigate();
  const [phase, setPhase] = useState<'ready' | 'recording' | 'uploading'>('ready');
  const [seconds, setSeconds] = useState(0);
  const [paused, setPaused] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const auth = useAuth();

  const secondsRef = useRef(0);
  secondsRef.current = seconds;

  useEffect(() => {
    if (phase !== 'recording' || paused) return;
    const id = window.setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [phase, paused]);

  const goRecording = useCallback(() => {
    setSeconds(0);
    setPaused(false);
    setPhase('recording');
  }, []);

  const goReady = useCallback(() => {
    setPaused(false);
    setPhase('ready');
  }, []);

  const goUpload = useCallback(() => {
    setPhase('uploading');
  }, []);

  const saveRecording = useCallback(() => {
    setToast('Meeting saved');
    window.setTimeout(() => setToast(null), 1800);
    window.setTimeout(goReady, 550);
  }, [goReady]);

  const recording = phase === 'recording';
  const uploading = phase === 'uploading';

  return (
    <div
      className={`flex h-dvh flex-col transition-colors duration-500 bg-gradient-to-br from-[#f8fafc] via-[#f1f5f9] to-[#e2e8f0]`}
    >
      <div className="relative mx-auto flex h-dvh w-full max-w-md flex-col overflow-hidden">
        {/* ── RECORD SCREEN ──────────────────────────────────────── */}
        <div
          aria-hidden={recording || uploading}
          className={`flex h-dvh flex-col transition-all duration-[380ms] ease-out ${
            recording || uploading
              ? '-translate-x-4 opacity-0 pointer-events-none'
              : 'translate-x-0 opacity-100'
          }`}
        >
          {/* Header */}
          <div className="flex shrink-0 items-center justify-between px-6 pt-10">
            <div className="flex items-center gap-2.5">
              <OmMark />
              <span className="font-manrope text-[15px] font-extrabold tracking-tight text-slate-900">
                OpenMinutes
              </span>
            </div>
            <UserMenu
              email={auth.status === 'signed-in' ? auth.user.email : null}
              avatarUrl={auth.status === 'signed-in' ? auth.user.avatarUrl : null}
              signedIn={auth.status === 'signed-in'}
              light
            />
          </div>

          {/* Prompt text */}
          <p className="shrink-0 px-1.5 pt-7 text-center font-manrope text-2xl font-extrabold tracking-tight leading-snug text-slate-900">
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
            recording ? 'translate-x-0 opacity-100' : 'pointer-events-none translate-x-4 opacity-0'
          }`}
        >
          {/* Header */}
          <div className="flex shrink-0 items-center justify-between">
            <span className="size-9 shrink-0" aria-hidden />
            <span className="font-manrope text-xs font-black tracking-[2px] text-slate-900 uppercase">
              RECORDING
            </span>
            <span className="size-9 shrink-0" aria-hidden />
          </div>

          {/* Prompt */}
          <p className="shrink-0 mx-2.5 mt-8 text-center font-manrope text-[16px] font-semibold leading-relaxed text-slate-700">
            {paused ? (
              <>
                Meeting paused.
                <br />
                Tap <span className="font-extrabold text-slate-950">resume</span> to continue.
              </>
            ) : (
              <>
                Your meeting is being
                <br />
                <span className="font-extrabold text-slate-950">transcribed live.</span>
              </>
            )}
          </p>

          {/* Waveform */}
          <div className="flex shrink-0 mt-6 items-center justify-center py-4">
            <LiveWave active={recording} paused={paused} />
          </div>

          {/* Task cards — scrollable, fills remaining space */}
          <div className="min-h-0 flex-1 overflow-y-auto pr-0.5">
            <TaskCards />
          </div>

          {/* Timer */}
          <div className="shrink-0 pb-[120px] pt-4 text-center font-manrope text-[46px] font-black tracking-tight tabular-nums text-slate-950">
            {fmt(seconds)}
          </div>
        </div>

        {/* ── UPLOAD SCREEN ───────────────────────────────────────── */}
        <div
          aria-hidden={!uploading}
          className={`absolute inset-0 flex flex-col px-6 pt-10 transition-all duration-[380ms] ease-out ${
            uploading ? 'translate-x-0 opacity-100' : 'pointer-events-none translate-x-4 opacity-0'
          }`}
        >
          {/* Header */}
          <div className="flex shrink-0 items-center justify-between">
            <button
              type="button"
              onClick={goReady}
              aria-label="Back to record"
              className="grid size-9 shrink-0 place-items-center rounded-full border border-slate-300 bg-white text-slate-800 shadow-sm transition-all hover:bg-slate-100 hover:text-black active:scale-95"
            >
              <X className="size-4" />
            </button>
            <span className="font-manrope text-xs font-black tracking-[2px] text-slate-900 uppercase">
              UPLOAD
            </span>
            <span className="size-9 shrink-0" aria-hidden />
          </div>

          {/* Uploader — centered, padded above toolbar */}
          <div className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto pb-[120px] pt-8">
            <PartPicker
              maxBytes={maxUploadBytes}
              onSubmitted={(jobId) => navigate({ to: '/workspace/$jobId', params: { jobId } })}
            />
          </div>
        </div>

        {/* ── SHARED TOOLBAR ─────────────────────────────────────── */}
        {!uploading && (
          <Toolbar
            recording={recording}
            paused={paused}
            onStart={goRecording}
            onStop={saveRecording}
            onPauseToggle={() => setPaused((p) => !p)}
            onNew={goRecording}
            onUpload={goUpload}
          />
        )}

        {/* Toast — recording only */}
        {recording && (
          <div
            role="status"
            className={`pointer-events-none absolute bottom-[76px] left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-slate-900 px-5 py-2.5 font-manrope text-[13px] font-bold text-white shadow-xl transition-all duration-300 ${
              toast ? 'translate-y-0 opacity-100 scale-100' : 'translate-y-2 opacity-0 scale-95'
            }`}
          >
            {toast ?? ''}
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
  onUpload,
}: {
  recording: boolean;
  paused: boolean;
  onStart: () => void;
  onStop: () => void;
  onPauseToggle: () => void;
  onNew: () => void;
  onUpload: () => void;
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

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 flex shrink-0 flex-col items-center pb-3 pt-12">
      <div className="pointer-events-auto flex items-center gap-[22px] pb-3">
        {recording && (
          <button
            type="button"
            onClick={onPauseToggle}
            aria-label={paused ? 'Resume meeting' : 'Pause meeting'}
            className={`grid size-[52px] place-items-center rounded-full border text-white shadow-md outline-none transition-all active:scale-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
              paused
                ? 'border-amber-600/80 bg-amber-600 text-white'
                : 'border-slate-800 bg-slate-900 text-white hover:bg-slate-800'
            }`}
          >
            {paused ? (
              <Play className="size-[18px]" fill="currentColor" />
            ) : (
              <Pause className="size-[18px]" fill="currentColor" />
            )}
          </button>
        )}

        {recording ? (
          <button
            type="button"
            onClick={onStop}
            aria-label="Save meeting"
            className="grid size-[68px] place-items-center rounded-full bg-gradient-to-br from-[#ED474A] to-[#D9383B] text-white shadow-[0_12px_24px_-6px_rgba(217,56,59,0.5)] outline-none transition-all active:scale-90 hover:scale-[1.03] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-red-600"
          >
            <Square className="size-[22px]" fill="currentColor" />
          </button>
        ) : (
          /* ── Ready state: popup FAB ──────────────────────────── */
          <div className="relative grid place-items-center">
            {/* Upload — pops left */}
            <button
              type="button"
              onClick={handleUpload}
              aria-label="Upload a recording"
              className={`absolute grid size-[52px] place-items-center rounded-full border border-slate-800 bg-slate-900 text-white shadow-md outline-none transition-all duration-200 active:scale-90 hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
                popupOpen
                  ? 'translate-x-[-74px] scale-100 opacity-100'
                  : 'pointer-events-none translate-x-0 scale-50 opacity-0'
              }`}
            >
              <Upload className="size-[18px]" />
            </button>

            {/* Mic — pops right */}
            <button
              type="button"
              onClick={handleStart}
              aria-label="Start recording"
              className={`absolute grid size-[52px] place-items-center rounded-full border border-slate-800 bg-slate-900 text-white shadow-md outline-none transition-all duration-200 active:scale-90 hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
                popupOpen
                  ? 'translate-x-[74px] scale-100 opacity-100'
                  : 'pointer-events-none translate-x-0 scale-50 opacity-0'
              }`}
            >
              <Mic className="size-[18px]" />
            </button>

            {/* Center toggle */}
            <button
              type="button"
              onClick={() => setPopupOpen((v) => !v)}
              aria-label={popupOpen ? 'Close actions' : 'Open actions'}
              aria-expanded={popupOpen}
              className="relative z-10 grid size-[72px] place-items-center rounded-full bg-gradient-to-br from-[#ED474A] to-[#D9383B] text-white shadow-[0_14px_28px_-6px_rgba(217,56,59,0.5)] outline-none transition-all active:scale-90 hover:scale-[1.04] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-red-600"
            >
              <Plus
                className="size-[26px] transition-transform duration-200"
                strokeWidth={2.4}
                style={{ transform: popupOpen ? 'rotate(45deg)' : 'rotate(0deg)' }}
              />
            </button>
          </div>
        )}

        {recording && (
          <button
            type="button"
            onClick={onNew}
            aria-label="Discard this meeting and start a new one"
            className="grid size-[52px] place-items-center rounded-full border border-slate-800 bg-slate-900 text-white shadow-md outline-none transition-all active:scale-90 hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
          >
            <Plus className="size-[16px]" strokeWidth={2.4} />
          </button>
        )}
      </div>
    </div>
  );
}

/* ── Goal Card ───────────────────────────────────────────────────────────── */

const CHAR_LIMIT = 200;
const SEED_TEXT =
  'Sprint planning \u2014 review last week\u2019s backlog, estimate new tickets, assign owners for the upcoming release.';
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
    el.style.height = 'auto';
    el.style.height = `${Math.max(120, el.scrollHeight)}px`;
  }, [value]);

  return (
    <div
      className={`flex h-full flex-col rounded-2xl border bg-white p-5 shadow-[0_4px_20px_-4px_rgba(0,0,0,0.08)] transition-all duration-200 ${
        over
          ? 'border-red-600 ring-2 ring-red-600/20'
          : 'border-slate-300 focus-within:border-slate-900 focus-within:ring-2 focus-within:ring-slate-900/10'
      }`}
    >
      <span className="mb-2.5 font-manrope text-xs font-bold uppercase tracking-wider text-slate-700">
        What do you want to get out of this meeting?
      </span>

      <textarea
        ref={textareaRef}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="e.g. Decide on Q3 roadmap, unblock the design team..."
        aria-label="Meeting goal"
        className="min-h-[120px] w-full flex-1 resize-none border-none bg-transparent font-sans text-[20px] font-semibold leading-relaxed text-slate-900 outline-none placeholder:text-slate-400"
      />

      <div className="mt-3.5 flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
        <span
          className={`font-manrope text-[15px] font-extrabold ${over ? 'text-red-600' : 'text-slate-700'}`}
        >
          <span className={over ? 'text-red-600' : 'text-slate-950'}>{len}</span>
          <span className="text-slate-500"> / {CHAR_LIMIT}</span>
        </span>

        <div className="relative size-[26px]">
          <svg width="26" height="26" viewBox="0 0 30 30" className="rotate-[-90deg]" aria-hidden>
            <circle cx="15" cy="15" r="12" fill="none" stroke="#cbd5e1" strokeWidth="3.5" />
            <circle
              cx="15"
              cy="15"
              r="12"
              fill="none"
              stroke={over ? '#dc2626' : '#334155'}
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
    title: 'Create Dashboard Wireframe',
    note: 'Client wants more whitespace in the left sidebar.',
    badge: 'High',
  },
  {
    title: 'Review API Integration',
    note: 'Check rate limiting and auth token refresh flow.',
    badge: 'Medium',
  },
  {
    title: 'Update Onboarding Copy',
    note: 'Align tone with the new brand guidelines.',
    badge: 'Low',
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
  const next = useCallback(() => setCurrent((c) => Math.min(c + 1, TASKS.length - 1)), []);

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
      className="flex h-full flex-col gap-4 px-1"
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
          className="grid size-8 place-items-center rounded-full border border-slate-300 bg-white text-slate-800 shadow-sm transition-all hover:bg-slate-100 hover:text-black active:scale-95 disabled:invisible disabled:opacity-0"
        >
          <ChevronLeft className="size-4" />
        </button>

        <span className="text-xs font-bold tracking-wide text-slate-700">
          {current + 1} / {TASKS.length}
        </span>

        <button
          type="button"
          onClick={next}
          disabled={current === TASKS.length - 1}
          aria-label="Next task"
          className="grid size-8 place-items-center rounded-full border border-slate-300 bg-white text-slate-800 shadow-sm transition-all hover:bg-slate-100 hover:text-black active:scale-95 disabled:invisible disabled:opacity-0"
        >
          <ChevronRight className="size-4" />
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
      className={`flex flex-col rounded-[22px] border-2 p-5 py-6 shadow-[0_4px_20px_-4px_rgba(0,0,0,0.08)] transition-all duration-200 ${
        checked
          ? 'border-indigo-500 bg-indigo-50/70'
          : skipped
            ? 'border-slate-300 bg-slate-100/80 opacity-75'
            : 'border-slate-300 bg-white'
      }`}
    >
      {/* Badge */}
      <span
        className={`mb-2 inline-flex w-fit rounded-full px-3 py-0.5 font-manrope text-[11px] font-black tracking-wide uppercase transition-colors ${
          checked
            ? 'bg-indigo-100 text-indigo-900'
            : skipped
              ? 'bg-slate-200 text-slate-800'
              : 'bg-red-100 text-red-900'
        }`}
      >
        {checked ? 'Completed' : skipped ? 'Skipped' : task.badge}
      </span>

      {/* Title */}
      <h3
        className={`mb-1.5 font-manrope text-[17px] font-extrabold transition-colors mt-2 ${
          checked || skipped ? 'text-slate-500 line-through' : 'text-slate-950'
        }`}
      >
        {task.title}
      </h3>

      {/* Note */}
      <p
        className={`text-[13px] font-semibold leading-relaxed transition-colors ${
          skipped ? 'text-slate-500' : 'text-slate-700'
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
          className="grid size-10 place-items-center rounded-full border border-slate-300 bg-white text-slate-800 shadow-sm transition-all hover:border-slate-400 hover:bg-slate-100 hover:text-slate-950 active:scale-95"
        >
          <X className="size-[18px]" strokeWidth={2.4} />
        </button>

        <button
          type="button"
          onClick={onCheck}
          aria-label={checked ? 'Uncheck task' : 'Mark task as done'}
          className={`grid size-10 place-items-center rounded-full transition-all active:scale-95 ${
            checked
              ? 'bg-indigo-600 text-white shadow-md hover:bg-indigo-700'
              : 'border border-slate-300 bg-white text-slate-800 shadow-sm hover:border-slate-400 hover:bg-slate-100 hover:text-slate-950'
          }`}
        >
          <Check className="size-[18px]" strokeWidth={2.4} />
        </button>
      </div>
    </div>
  );
}

/* ── Recording sub-components ────────────────────────────────────────────── */

const BAR_COUNT = 42;

function LiveWave({ active, paused }: { active: boolean; paused: boolean }) {
  const [heights, setHeights] = useState<number[]>(() => Array(BAR_COUNT).fill(8));
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    if (!active || paused || reducedMotion) {
      setHeights(Array(BAR_COUNT).fill(8));
      return;
    }
    const id = window.setInterval(() => {
      setHeights(() => Array.from({ length: BAR_COUNT }, () => 6 + Math.random() * 62));
    }, 120);
    return () => window.clearInterval(id);
  }, [active, paused, reducedMotion]);

  return (
    <div className="flex h-[70px] items-center gap-[3px]" aria-hidden>
      {heights.map((h, i) => (
        <span
          key={i}
          className="block w-[3px] rounded-full bg-slate-900 transition-[height] duration-100"
          style={{ height: `${h}px` }}
        />
      ))}
    </div>
  );
}

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReduced(query.matches);
    const onChange = (e: MediaQueryListEvent) => setReduced(e.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);
  return reduced;
}
