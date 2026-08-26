import { useEffect, useState } from 'react';
import { Check, Clock, FileAudio } from 'lucide-react';
import type { Job } from '~/shared/types';
import { formatBytes, formatMs } from '~/client/lib/format';
import { cn } from '~/client/lib/format';
import { AppHeader } from '~/client/components/ui/AppHeader';

export function JobProgress({ job, embedded }: { job: Job; embedded?: boolean }) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, []);

  const startedAt = Date.parse(job.createdAt);
  const elapsedMs = Number.isFinite(startedAt) ? Math.max(0, now - startedAt) : 0;

  const processing = job.status === 'queued' || job.status === 'transcribing';
  const done = job.status === 'completed';

  const steps = [
    { label: 'Upload', state: 'done' as const },
    {
      label: 'Transcribe',
      state:
        job.status === 'transcribing'
          ? ('active' as const)
          : done
            ? ('done' as const)
            : ('pending' as const),
    },
    {
      label: 'Generate minutes',
      state: done ? ('active' as const) : ('pending' as const),
    },
  ];

  const inner = (
    <div className="flex flex-1 flex-col justify-center py-12 fade-up">
      <div className="mb-8 space-y-1.5">
        {job.audios.map((audio, i) => (
          <div key={audio.id} className="flex items-center gap-3 text-slate-400">
            <FileAudio className="size-4 shrink-0" aria-hidden />
            <span className="truncate text-sm">
              {i > 0 && <span className="tabular-nums">{formatMs(audio.startOffsetMs)} · </span>}
              {audio.filename}
              {audio.size ? ` · ${formatBytes(audio.size)}` : ''}
            </span>
          </div>
        ))}
      </div>

      <h1 className="font-manrope text-3xl font-black leading-tight tracking-tight text-white sm:text-4xl">
        {job.status === 'queued' && 'Preparing your recording'}
        {job.status === 'transcribing' && 'Transcribing your recording'}
        {done && 'Generating your minutes'}
      </h1>

      <ol className="mt-10 space-y-0" aria-label="Processing steps">
        {steps.map((step, i) => (
          <li key={step.label} className="flex gap-4">
            <div className="flex flex-col items-center">
              <span
                className={cn(
                  'grid size-8 shrink-0 place-items-center rounded-full border text-sm',
                  step.state === 'done' && 'border-honey-400 bg-honey-400 text-slate-950',
                  step.state === 'active' && 'border-honey-400/60 bg-transparent text-honey-300',
                  step.state === 'pending' && 'border-white/10 text-slate-500',
                )}
              >
                {step.state === 'done' ? (
                  <Check className="size-4" aria-hidden />
                ) : (
                  <span>{i + 1}</span>
                )}
              </span>
              {i < steps.length - 1 && (
                <span
                  className={cn(
                    'my-1 w-px flex-1 min-h-6',
                    step.state === 'done' ? 'bg-honey-400/50' : 'bg-white/10',
                  )}
                />
              )}
            </div>
            <div className="pb-8 pt-1">
              <p
                className={cn(
                  'text-base font-medium',
                  step.state === 'pending' && 'text-slate-500',
                )}
              >
                {step.label}
              </p>
              <p className="mt-0.5 text-sm text-slate-400">
                {step.label === 'Transcribe' &&
                  (step.state === 'active'
                    ? 'The audio is being transcribed. Larger files take longer.'
                    : 'Done')}
                {step.label === 'Generate minutes' &&
                  (step.state === 'active'
                    ? 'Extracting decisions, action items and key points.'
                    : step.state === 'done'
                      ? 'Done'
                      : 'Awaiting the transcript.')}
              </p>
            </div>
          </li>
        ))}
      </ol>

      <div className="space-y-3">
        <div
          className="progress-indeterminate h-1 w-full rounded-full bg-white/10"
          aria-hidden={!processing}
        />
        <p className="flex items-center gap-2 text-sm tabular-nums text-slate-400">
          <Clock className="size-4" aria-hidden />
          {formatMs(elapsedMs)} elapsed
        </p>
      </div>
    </div>
  );

  if (embedded) return inner;

  return (
    <div className="relative min-h-dvh overflow-hidden bg-[#090A0F] text-white">
      <div
        aria-hidden
        className="pointer-events-none absolute -left-32 -top-32 h-[500px] w-[500px] rounded-full bg-rose-600/15 blur-[120px]"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute -right-32 top-1/3 h-[500px] w-[500px] rounded-full bg-indigo-600/10 blur-[140px]"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-[0.035] mix-blend-overlay"
        style={{
          backgroundImage: `url("data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='noiseFilter'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.8' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23noiseFilter)'/%3E%3C/svg%3E")`,
        }}
      />
      <div className="relative z-10 mx-auto flex min-h-dvh max-w-md flex-col px-6 py-10">
        <AppHeader />
        {inner}
      </div>
    </div>
  );
}
