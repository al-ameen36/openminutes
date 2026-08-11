import { useEffect, useState } from 'react'
import { Check, Clock, FileAudio } from 'lucide-react'
import { Link } from '@tanstack/react-router'

import type { Job } from '~/shared/types'
import { formatBytes, formatMs } from '~/client/lib/format'
import { cn } from '~/client/lib/format'
import { Logo } from '~/client/components/ui/Logo'

export function JobProgress({
  job,
  minutesPhase,
  enhanceEnabled,
}: {
  job: Job
  minutesPhase: 'idle' | 'working' | 'done'
  enhanceEnabled: boolean
}) {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(interval)
  }, [])

  const startedAt = Date.parse(job.createdAt)
  const elapsedMs = Number.isFinite(startedAt) ? Math.max(0, now - startedAt) : 0

  const queued = job.status === 'queued'
  const cleaning = job.status === 'cleaning'
  const transcribing = job.status === 'transcribing'
  const inProgress = cleaning || transcribing
  const done = job.status === 'completed'
  const minutesActive = done && minutesPhase !== 'done'

  const steps = [
    { kind: 'upload', label: 'Upload', state: 'done' as const },
    ...(enhanceEnabled
      ? [
          {
            kind: 'clean',
            label: 'Clean audio',
            state: cleaning
              ? ('active' as const)
              : transcribing || done
                ? ('done' as const)
                : ('pending' as const),
          },
        ]
      : []),
    {
      kind: 'transcribe',
      label: 'Transcribe',
      state: done
        ? ('done' as const)
        : transcribing
          ? ('active' as const)
          : ('pending' as const),
    },
    {
      kind: 'minutes',
      label: 'Generate minutes',
      state: done ? (minutesActive ? ('active' as const) : ('done' as const)) : ('pending' as const),
    },
  ]

  return (
    <div className="min-h-dvh bg-desk-900 text-white">
      <div className="mx-auto flex min-h-dvh max-w-xl flex-col px-6 py-10">
        <header className="flex items-center justify-between">
          <Logo />
          <Link
            to="/"
            className="text-sm text-desk-400 transition-colors hover:text-white"
          >
            Start over
          </Link>
        </header>

        <div className="flex flex-1 flex-col justify-center py-12 fade-up">
          <div className="mb-8 flex items-center gap-3 text-desk-400">
            <FileAudio className="size-4" aria-hidden />
            <span className="truncate text-sm">
              {job.audio.filename}
              {job.audio.size ? ` · ${formatBytes(job.audio.size)}` : ''}
            </span>
          </div>

          <h1 className="font-display text-3xl font-medium leading-tight tracking-tight text-white sm:text-4xl">
            {cleaning && 'Cleaning your audio'}
            {queued && 'Preparing your recording'}
            {transcribing && 'Transcribing your recording'}
            {done && 'Generating your minutes'}
          </h1>

          <ol className="mt-10 space-y-0" aria-label="Processing steps">
            {steps.map((step, i) => (
              <li key={step.label} className="flex gap-4">
                <div className="flex flex-col items-center">
                  <span
                    className={cn(
                      'grid size-8 shrink-0 place-items-center rounded-full border text-sm',
                      step.state === 'done' &&
                        'border-honey-400 bg-honey-400 text-desk-950',
                      step.state === 'active' &&
                        'border-honey-400/60 bg-transparent text-honey-300',
                      step.state === 'pending' &&
                        'border-desk-line text-desk-500',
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
                        step.state === 'done' ? 'bg-honey-400/50' : 'bg-desk-line',
                      )}
                    />
                  )}
                </div>
                <div className="pb-8 pt-1">
                  <p
                    className={cn(
                      'text-base font-medium',
                      step.state === 'pending' && 'text-desk-500',
                    )}
                  >
                    {step.label}
                  </p>
                  <p className="mt-0.5 text-sm text-desk-400">
                    {step.kind === 'clean' &&
                      (step.state === 'active'
                        ? 'Removing background noise with DeepFilterNet.'
                        : step.state === 'done'
                          ? 'Done'
                          : 'Awaiting the upload.')}
                    {step.kind === 'transcribe' &&
                      (step.state === 'active'
                        ? 'Speechmatics is processing the audio. Larger files take longer.'
                        : step.state === 'done'
                          ? 'Done'
                          : 'Awaiting the upload.')}
                    {step.kind === 'minutes' &&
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
              aria-hidden={!inProgress}
            />
            <p className="flex items-center gap-2 text-sm tabular-nums text-desk-400">
              <Clock className="size-4" aria-hidden />
              {formatMs(elapsedMs)} elapsed
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}
