import { useEffect, useState } from 'react'
import { createFileRoute, Link } from '@tanstack/react-router'
import { AlertTriangle, RefreshCcw } from 'lucide-react'

import type { MeetingMinutes } from '~/client/minutes/types'
import { minutesService } from '~/client/minutes/service'
import { useJob, useRetryJob } from '~/client/hooks/useJob'
import { titleFromFilename } from '~/client/lib/format'
import { Button } from '~/client/components/ui/Button'
import { Logo } from '~/client/components/ui/Logo'
import { JobProgress } from '~/client/components/processing/JobProgress'
import { WorkspaceView } from '~/client/components/workspace/WorkspaceView'

export const Route = createFileRoute('/workspace/$jobId')({
  component: WorkspacePage,
})

function WorkspacePage() {
  const { jobId } = Route.useParams()
  const jobQuery = useJob(jobId)
  const retry = useRetryJob(jobId)
  const [minutesPhase, setMinutesPhase] = useState<'idle' | 'working' | 'done'>('idle')
  const [minutes, setMinutes] = useState<MeetingMinutes | null>(null)

  const job = jobQuery.data ?? null

  useEffect(() => {
    if (job?.status === 'completed' && job.transcript && minutesPhase === 'idle') {
      setMinutesPhase('working')
    }
  }, [job, minutesPhase])

  useEffect(() => {
    if (job?.status !== 'completed' || !job.transcript || minutesPhase !== 'working') return
    const timer = setTimeout(() => {
      void minutesService
        .generate(job.transcript!, { title: titleFromFilename(job.audio.filename) })
        .then((result) => {
          setMinutes(result)
          setMinutesPhase('done')
        })
        .catch((err: unknown) => {
          console.error('Minutes generation failed', err)
          setMinutes(fallbackMinutes(job.audio.filename))
          setMinutesPhase('done')
        })
    }, 350)
    return () => clearTimeout(timer)
  }, [job, minutesPhase])

  if (jobQuery.isPending) {
    return <FullScreenSkeleton />
  }

  if (jobQuery.isError || !job) {
    return (
      <ErrorScreen
        title="We couldn't find these minutes"
        message={
          jobQuery.error?.message ??
          'This workspace no longer exists. It may have expired or the server restarted.'
        }
        retryLabel="Start over"
        onRetry={() => window.history.replaceState(null, '', '/')}
      />
    )
  }

  if (job.status === 'failed') {
    return (
      <ErrorScreen
        title="We couldn't generate your minutes"
        message={job.error?.message ?? 'Something went wrong while processing the audio.'}
        retryable={job.error?.retryable ?? false}
        onRetry={() => retry.mutate()}
        retrying={retry.isPending}
        retryLabel="Try again"
      />
    )
  }

  if (job.status === 'completed' && minutes && minutesPhase === 'done') {
    return <WorkspaceView job={job} minutes={minutes} />
  }

  return <JobProgress job={job} minutesPhase={minutesPhase} />
}

function FullScreenSkeleton() {
  return (
    <div className="grid min-h-dvh place-items-center bg-desk-900 text-white">
      <div className="flex flex-col items-center gap-4 fade-up">
        <Logo />
        <p className="text-sm text-desk-400">Loading workspace…</p>
      </div>
    </div>
  )
}

function fallbackMinutes(filename: string): MeetingMinutes {
  return {
    title: titleFromFilename(filename),
    date: null,
    durationMs: null,
    language: null,
    participants: [],
    overview: [],
    discussionPoints: [],
    decisions: [],
    actionItems: [],
    conclusions: [],
    generatedWith: 'fallback',
  }
}

function ErrorScreen({
  title,
  message,
  retryable = false,
  retrying = false,
  onRetry,
  retryLabel,
}: {
  title: string
  message: string
  retryable?: boolean
  retrying?: boolean
  onRetry: () => void
  retryLabel: string
}) {
  return (
    <div className="min-h-dvh bg-desk-900 text-white">
      <div className="mx-auto flex min-h-dvh max-w-xl flex-col px-6 py-10">
        <header className="flex items-center justify-between">
          <Logo />
          <Link to="/" className="text-sm text-desk-400 transition-colors hover:text-white">
            Home
          </Link>
        </header>
        <div className="flex flex-1 flex-col items-center justify-center py-12 text-center fade-up">
          <span className="mb-6 grid size-14 place-items-center rounded-2xl bg-berry-500/15 text-berry-500">
            <AlertTriangle className="size-7" aria-hidden />
          </span>
          <h1 className="font-display text-3xl font-medium tracking-tight">{title}</h1>
          <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-desk-400">{message}</p>
          <div className="mt-8 flex items-center gap-3">
            {retryable ? (
              <Button size="lg" onClick={onRetry} loading={retrying}>
                {!retrying && <RefreshCcw className="size-4" aria-hidden />}
                {retryLabel}
              </Button>
            ) : (
              <Button size="lg" onClick={() => (window.location.href = '/')}>
                {retryLabel}
              </Button>
            )}
            <Link
              to="/"
              className="rounded-full border border-desk-line px-5 py-3 text-sm font-medium text-desk-400 transition-colors hover:bg-white/5 hover:text-white"
            >
              New transcript
            </Link>
          </div>
        </div>
      </div>
    </div>
  )
}
