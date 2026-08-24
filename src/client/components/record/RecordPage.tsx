import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Check, Copy, Download, Mic, MicOff, RotateCcw, Square, Target } from 'lucide-react';

import { isReady, useRequireAuth } from '~/client/auth/session';
import { track } from '~/client/analytics';
import { useSpeechmaticsRT } from '~/client/hooks/useSpeechmaticsRT';
import { useAiCoach } from '~/client/hooks/useAiCoach';
import { Logo } from '~/client/components/ui/Logo';
import { ToolsMenu } from '~/client/components/ui/ToolsMenu';
import { UserMenu } from '~/client/components/ui/UserMenu';
import { AuthSkeleton } from '~/client/components/ui/AuthSkeleton';
import { Button } from '~/client/components/ui/Button';
import { useToast } from '~/client/components/ui/Toast';
import type { CoachingAdvice, LiveInsight } from '~/shared/types';
import type { TranscriptSegment } from '~/client/hooks/useSpeechmaticsRT';
import { cn } from '~/client/lib/format';

type Phase = 'coaching' | 'recording' | 'review';

const INSIGHT_LABELS: Record<LiveInsight['type'], string> = {
  action_item: 'Action item',
  decision: 'Decision',
  question: 'Question',
  commitment: 'Commitment',
  blocker: 'Blocker',
  follow_up: 'Follow-up',
};

export function RecordPage() {
  const auth = useRequireAuth();
  if (!isReady(auth)) return <AuthSkeleton />;
  const user = auth.status === 'signed-in' ? auth.user : null;
  return (
    <RecordView
      email={user?.email ?? ''}
      avatarUrl={user?.avatarUrl ?? null}
      signedIn={user != null}
    />
  );
}

function RecordView({
  email,
  avatarUrl,
  signedIn,
}: {
  email: string;
  avatarUrl: string | null;
  signedIn: boolean;
}) {
  const [phase, setPhase] = useState<Phase>('coaching');
  const [goal, setGoal] = useState('');
  const [context, setContext] = useState('');

  const recorder = useSpeechmaticsRT();
  const coach = useAiCoach();
  const { showToast } = useToast();

  // Surface transcription errors as toasts (once per error string).
  const lastErrorRef = useRef<string | null>(null);
  useEffect(() => {
    if (recorder.state.error && recorder.state.error !== lastErrorRef.current) {
      lastErrorRef.current = recorder.state.error;
      showToast({
        variant: 'error',
        title: 'Recording problem',
        description: recorder.state.error,
      });
    }
    if (!recorder.state.error) lastErrorRef.current = null;
  }, [recorder.state.error, showToast]);

  const startRecording = () => {
    setPhase('recording');
    track('recording_started', { hasCoaching: !!coach.advice });
    void recorder.startRecording();
  };

  const stopRecording = async () => {
    await recorder.stopRecording();
    setPhase('review');
  };

  const resetAll = () => {
    recorder.reset();
    coach.reset();
    setPhase('coaching');
  };

  return (
    <div className="relative min-h-dvh overflow-hidden bg-desk-900 text-white">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(60% 45% at 50% -5%, rgb(233 171 68 / 0.13), transparent 70%), radial-gradient(40% 35% at 85% 100%, rgb(96 105 140 / 0.16), transparent 70%)',
        }}
      />

      <div className="relative mx-auto flex min-h-dvh max-w-2xl flex-col px-6 pb-16 pt-8 sm:px-8">
        <header className="fade-up relative z-50 flex items-center justify-between">
          <Logo />
          <div className="flex items-center gap-3">
            <ToolsMenu />
            <UserMenu email={email} avatarUrl={avatarUrl} signedIn={signedIn} />
          </div>
        </header>

        <main className="flex flex-1 flex-col justify-center py-14">
          {phase === 'coaching' && (
            <CoachingPhase
              goal={goal}
              context={context}
              onGoal={setGoal}
              onContext={setContext}
              coaching={coach.advice}
              loading={coach.coachingLoading}
              error={coach.coachingError}
              onRequest={() => void coach.requestCoaching(goal, context)}
              onStart={startRecording}
              onSkip={startRecording}
            />
          )}
          {phase === 'recording' && (
            <RecordingPhase
              recorder={recorder}
              coaching={coach.advice}
              insights={coach.insights}
              insightsLoading={coach.insightsLoading}
              onInsights={(chunk) => void coach.requestInsights(chunk, goal)}
              onStop={() => void stopRecording()}
              onRetry={() => void recorder.startRecording()}
            />
          )}
          {phase === 'review' && (
            <ReviewPhase
              segments={recorder.state.segments}
              durationMs={recorder.state.durationMs}
              onReset={resetAll}
            />
          )}
        </main>
      </div>
    </div>
  );
}

/** The light card treatment shared with the home uploader. */
function PaperCard({
  children,
  className,
  delay = 0,
}: {
  children: ReactNode;
  className?: string;
  delay?: number;
}) {
  return (
    <div
      className={cn('fade-up rounded-3xl bg-paper-50 text-ink-950 shadow-raise', className)}
      style={{ animationDelay: `${delay}ms` }}
    >
      {children}
    </div>
  );
}

/* ── Coaching ─────────────────────────────────────────────────────────────── */

function CoachingPhase({
  goal,
  context,
  onGoal,
  onContext,
  coaching,
  loading,
  error,
  onRequest,
  onStart,
  onSkip,
}: {
  goal: string;
  context: string;
  onGoal: (value: string) => void;
  onContext: (value: string) => void;
  coaching: CoachingAdvice | null;
  loading: boolean;
  error: string | null;
  onRequest: () => void;
  onStart: () => void;
  onSkip: () => void;
}) {
  return (
    <>
      <p
        className="fade-up mb-5 inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.22em] text-desk-400"
        style={{ animationDelay: '60ms' }}
      >
        <span className="h-px w-6 bg-honey-400/60" aria-hidden />
        Before you start
      </p>

      <h1
        className="fade-up font-display text-[2.2rem] font-medium leading-[1.08] tracking-tight sm:text-5xl"
        style={{ animationDelay: '120ms' }}
      >
        Tell us the goal. Get a <span className="highlight-sweep">game plan.</span>
      </h1>

      <p
        className="fade-up mt-5 max-w-lg text-[15px] leading-relaxed text-desk-400"
        style={{ animationDelay: '200ms' }}
      >
        Describe what you want from the meeting and get suggested questions, talking points and
        risks to watch — then record with a live transcript alongside.
      </p>

      {!coaching ? (
        <PaperCard delay={280} className="mt-10">
          <form
            className="flex flex-col items-center p-6 sm:p-10"
            onSubmit={(e) => {
              e.preventDefault();
              onRequest();
            }}
          >
            <span className="grid size-12 place-items-center rounded-2xl bg-paper-100 text-ink-600">
              <Mic className="size-6" aria-hidden />
            </span>
            <h3 className="mt-4 text-base font-medium">What do you want from this meeting?</h3>
            <p className="mt-1 text-sm text-ink-500">
              Be specific — the more context, the better the plan.
            </p>

            <div className="mt-6 w-full space-y-4">
              <textarea
                value={goal}
                onChange={(e) => onGoal(e.target.value)}
                rows={4}
                required
                minLength={10}
                placeholder="e.g. Push back on the tight deadlines and leave with a realistic timeline…"
                aria-label="Meeting goal"
                className="w-full resize-y rounded-xl border border-paper-300 bg-paper-100/70 px-3 py-2.5 text-sm text-ink-950 placeholder:text-ink-400 outline-none transition-colors focus:border-honey-500 focus:ring-2 focus:ring-honey-500/20"
              />
              <input
                value={context}
                onChange={(e) => onContext(e.target.value)}
                placeholder="Extra context (optional) — attendees, history, constraints…"
                aria-label="Extra context"
                className="w-full rounded-xl border border-paper-300 bg-paper-100/70 px-3 py-2.5 text-sm text-ink-950 placeholder:text-ink-400 outline-none transition-colors focus:border-honey-500 focus:ring-2 focus:ring-honey-500/20"
              />
              {error && (
                <p role="alert" className="text-sm text-berry-600">
                  {error}
                </p>
              )}
              <Button
                type="submit"
                size="large"
                loading={loading}
                disabled={goal.trim().length < 10}
                className="w-full py-2"
              >
                Write my game plan
              </Button>
              <button
                type="button"
                onClick={onSkip}
                className="text-sm font-medium text-ink-500 underline decoration-paper-300 underline-offset-2 transition-colors hover:text-ink-800"
              >
                Skip the plan — just record
              </button>
            </div>
          </form>
        </PaperCard>
      ) : (
        <PaperCard delay={280} className="mt-10">
          <div className="p-6 sm:p-10">
            <div className="flex items-start gap-4">
              <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-paper-100 text-ink-600">
                <Target className="size-6" aria-hidden />
              </span>
              <div>
                <h3 className="text-base font-medium">Your game plan</h3>
                <p className="mt-1 text-sm leading-relaxed text-ink-500">{coaching.approach}</p>
              </div>
            </div>

            <PlanList title="Ask these" items={coaching.suggestedQuestions} />
            <PlanList title="Cover these" items={coaching.talkingPoints} />
            <PlanList title="Watch out for" items={coaching.risks} />

            <div className="mt-8 flex justify-end">
              <Button size="large" onClick={onStart} className="py-2">
                Start recording
              </Button>
            </div>
          </div>
        </PaperCard>
      )}
    </>
  );
}

function PlanList({ title, items }: { title: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <div className="mt-6 border-t border-paper-200 pt-5">
      <p className="mb-3 text-[11px] font-semibold uppercase tracking-[0.18em] text-ink-400">
        {title}
      </p>
      <ul className="space-y-2">
        {items.map((item, i) => (
          <li key={i} className="flex gap-2.5 text-sm leading-relaxed text-ink-800">
            <span className="mt-2 size-1 shrink-0 rounded-full bg-honey-500" aria-hidden />
            {item}
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ── Recording ────────────────────────────────────────────────────────────── */

function RecordingPhase({
  recorder,
  coaching,
  insights,
  insightsLoading,
  onInsights,
  onStop,
  onRetry,
}: {
  recorder: ReturnType<typeof useSpeechmaticsRT>;
  coaching: CoachingAdvice | null;
  insights: LiveInsight[];
  insightsLoading: boolean;
  onInsights: (transcriptChunk: string) => void;
  onStop: () => void;
  onRetry: () => void;
}) {
  const { state } = recorder;
  const isLive = state.status === 'recording';
  const hasError = state.status === 'error';
  const scrollRef = useRef<HTMLDivElement>(null);
  const lastChunkRef = useRef('');

  // Ask for insights once ~200 chars of new final transcript have accumulated.
  useEffect(() => {
    if (!isLive) return;
    const chunk = state.segments.map((s) => s.text).join(' ');
    if (chunk.length > lastChunkRef.current.length + 200) {
      lastChunkRef.current = chunk;
      onInsights(chunk);
    }
  }, [isLive, state.segments, onInsights]);

  // Keep the latest line in view.
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [state.segments, state.partial]);

  return (
    <>
      <p
        className="fade-up mb-5 inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.22em] text-desk-400"
        style={{ animationDelay: '60ms' }}
      >
        <span className="h-px w-6 bg-honey-400/60" aria-hidden />
        Recording
      </p>

      <h1
        className="fade-up font-display text-4xl font-medium leading-tight tracking-tight"
        style={{ animationDelay: '120ms' }}
      >
        Speak naturally.
      </h1>

      {/* Control bar */}
      <PaperCard delay={200} className="mt-8">
        <div className="flex items-center justify-between gap-4 p-5">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            {state.status === 'connecting' ? (
              <span className="inline-flex items-center gap-2 text-sm text-honey-700">
                <span className="size-2 animate-pulse rounded-full bg-honey-500" aria-hidden />
                Connecting…
              </span>
            ) : isLive ? (
              <span className="relative inline-flex items-center gap-2 text-sm font-medium text-berry-600">
                <span className="relative flex size-2.5">
                  <span
                    className="absolute inset-0 animate-ping rounded-full bg-berry-500 opacity-75"
                    aria-hidden
                  />
                  <span className="relative size-2.5 rounded-full bg-berry-500" aria-hidden />
                </span>
                LIVE
              </span>
            ) : hasError ? (
              <span className="inline-flex items-center gap-2 text-sm font-medium text-berry-600">
                <MicOff className="size-4" aria-hidden />
                Not recording
              </span>
            ) : (
              <span className="inline-flex items-center gap-2 text-sm text-ink-400">
                <Mic className="size-4" aria-hidden />
                Microphone off
              </span>
            )}
            <span className="font-mono text-2xl tabular-nums text-ink-950">
              {formatClock(state.durationMs)}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {hasError && (
              <Button onClick={onRetry}>
                <RotateCcw className="size-3.5" aria-hidden />
                Try again
              </Button>
            )}
            <Button variant="destructive" onClick={onStop} disabled={!isLive}>
              <Square className="size-3.5 fill-current" aria-hidden />
              Stop
            </Button>
          </div>
        </div>
        {hasError && state.error && (
          <p
            role="alert"
            className="border-t border-paper-200 px-5 py-3 text-sm leading-relaxed text-berry-600"
          >
            {state.error}
          </p>
        )}
      </PaperCard>

      {/* Transcript */}
      <PaperCard delay={280} className="mt-4">
        <div
          ref={scrollRef}
          className="max-h-[40dvh] space-y-4 overflow-y-auto p-6"
          aria-label="Live transcript"
        >
          {state.segments.length === 0 && !state.partial ? (
            <p className="py-10 text-center text-sm text-ink-400">
              {state.status === 'connecting'
                ? 'Warming up the microphone…'
                : 'Transcript lines will appear here as people speak.'}
            </p>
          ) : (
            <>
              {state.segments.map((segment, i) => (
                <TranscriptLine key={`${segment.startMs}-${i}`} segment={segment} />
              ))}
              {state.partial && <TranscriptLine segment={state.partial} partial />}
            </>
          )}
        </div>
      </PaperCard>

      {/* Game plan + live notes */}
      {(coaching || insights.length > 0 || insightsLoading) && (
        <div className="fade-up mt-4 grid gap-4 sm:grid-cols-2" style={{ animationDelay: '340ms' }}>
          {coaching && (
            <div className="rounded-3xl border border-desk-line bg-white/[0.03] p-5">
              <SectionLabel>Game plan</SectionLabel>
              <p className="mt-3 line-clamp-6 text-sm leading-relaxed text-desk-400">
                {coaching.approach}
              </p>
              {coaching.suggestedQuestions.length > 0 && (
                <ul className="mt-3 space-y-1.5">
                  {coaching.suggestedQuestions.slice(0, 3).map((q, i) => (
                    <li key={i} className="line-clamp-2 text-xs leading-relaxed text-desk-500">
                      · {q}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          <div className="rounded-3xl border border-desk-line bg-white/[0.03] p-5">
            <SectionLabel>
              Live notes
              {insightsLoading && (
                <span className="ml-2 animate-pulse text-honey-400">thinking…</span>
              )}
            </SectionLabel>
            {insights.length === 0 ? (
              <p className="mt-3 text-sm text-desk-500">
                Action items and decisions show up here while you talk.
              </p>
            ) : (
              <ul className="mt-3 max-h-48 space-y-3 overflow-y-auto">
                {[...insights].reverse().map((insight) => (
                  <li key={insight.id}>
                    <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-desk-500">
                      {INSIGHT_LABELS[insight.type]}
                    </p>
                    <p className="mt-0.5 text-sm leading-snug text-desk-400">{insight.text}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </>
  );
}

function SectionLabel({ children }: { children: ReactNode }) {
  return (
    <p className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.22em] text-desk-500">
      <span className="h-px w-4 bg-honey-400/60" aria-hidden />
      {children}
    </p>
  );
}

function TranscriptLine({ segment, partial }: { segment: TranscriptSegment; partial?: boolean }) {
  return (
    <div className={cn('flex gap-3', partial && 'opacity-70')}>
      {segment.speaker && (
        <span className="mt-0.5 h-fit shrink-0 rounded-full border border-paper-200 bg-paper-100 px-2 py-0.5 text-[11px] font-medium text-ink-500">
          {segment.speaker.replace(/^S/, 'Speaker ')}
        </span>
      )}
      <p
        className={cn('text-sm leading-relaxed', partial ? 'italic text-ink-400' : 'text-ink-800')}
      >
        {segment.text}
      </p>
    </div>
  );
}

/* ── Review ───────────────────────────────────────────────────────────────── */

function ReviewPhase({
  segments,
  durationMs,
  onReset,
}: {
  segments: TranscriptSegment[];
  durationMs: number;
  onReset: () => void;
}) {
  const { showToast } = useToast();
  const [copied, setCopied] = useState(false);

  const text = segments.map((s) => `${s.speaker ?? '?'}: ${s.text}`).join('\n\n');

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      showToast({
        variant: 'error',
        title: 'Copy failed',
        description: 'Select the text manually instead.',
      });
    }
  };

  const download = () => {
    const url = URL.createObjectURL(
      new Blob([`Meeting transcript (${formatClock(durationMs)})\n\n${text}`], {
        type: 'text/plain',
      }),
    );
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'meeting-transcript.txt';
    anchor.click();
    URL.revokeObjectURL(url);
  };

  return (
    <>
      <p
        className="fade-up mb-5 inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.22em] text-desk-400"
        style={{ animationDelay: '60ms' }}
      >
        <span className="h-px w-6 bg-honey-400/60" aria-hidden />
        Meeting finished · {formatClock(durationMs)}
      </p>

      <h1
        className="fade-up font-display text-4xl font-medium leading-tight tracking-tight"
        style={{ animationDelay: '120ms' }}
      >
        Here's your transcript.
      </h1>

      <div className="fade-up mt-8 flex flex-wrap gap-3" style={{ animationDelay: '200ms' }}>
        <Button onClick={copy} variant={copied ? 'secondary' : 'primary'}>
          {copied ? (
            <Check className="size-4" aria-hidden />
          ) : (
            <Copy className="size-4" aria-hidden />
          )}
          {copied ? 'Copied' : 'Copy transcript'}
        </Button>
        <Button variant="secondary" onClick={download}>
          <Download className="size-4" aria-hidden />
          Download .txt
        </Button>
        <Button variant="tertiary" onClick={onReset}>
          New meeting
        </Button>
      </div>

      <PaperCard delay={280} className="mt-6">
        <div
          className="max-h-[55dvh] space-y-4 overflow-y-auto p-6"
          aria-label="Meeting transcript"
        >
          {segments.map((segment, i) => (
            <TranscriptLine key={`${segment.startMs}-${i}`} segment={segment} />
          ))}
        </div>
      </PaperCard>
    </>
  );
}

/** mm:ss clock that rolls over to h:mm:ss past an hour. */
function formatClock(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const mm = hours > 0 ? String(minutes).padStart(2, '0') : String(minutes);
  const ss = String(seconds).padStart(2, '0');
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}
