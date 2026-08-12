import { useCallback, useEffect, useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { AlertTriangle, RefreshCcw } from 'lucide-react'

import type { MeetingMinutes } from '~/client/minutes/types'
import type { Transcript } from '~/shared/types'
import { buildMinutes } from '~/client/minutes/extractor'
import { useDeleteJob, useJob, useRenameJob, useRetryJob, useSaveSpeakerNames, useSaveTranscript } from '~/client/hooks/useJob'
import { titleFromFilename } from '~/client/lib/format'
import { getAppConfig } from '~/server/appConfig'
import { Button } from '~/client/components/ui/Button'
import { Logo } from '~/client/components/ui/Logo'
import { JobProgress } from '~/client/components/processing/JobProgress'
import { WorkspaceView } from '~/client/components/workspace/WorkspaceView'

export const Route = createFileRoute('/workspace/$jobId')({
  loader: () => getAppConfig(),
  component: WorkspacePage,
})

function WorkspacePage() {
  const { jobId } = Route.useParams()
  const appConfig = Route.useLoaderData()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const jobQuery = useJob(jobId)
  const retry = useRetryJob(jobId)
  const save = useSaveTranscript(jobId)
  const rename = useRenameJob(jobId)
  const saveSpeakers = useSaveSpeakerNames(jobId)
  const deleteJobMutation = useDeleteJob()
  const [transcript, setTranscript] = useState<Transcript | null>(null)
  const [minutesPhase, setMinutesPhase] = useState<'idle' | 'working' | 'done'>('idle')
  const [minutes, setMinutes] = useState<MeetingMinutes | null>(null)
  const [renameError, setRenameError] = useState<string | null>(null)

  const job = jobQuery.data ?? null

  const handleDeleteWorkspace = useCallback(() => {
    deleteJobMutation.mutate(jobId, {
      onSuccess: () => {
        navigate({ to: '/' })
      },
    })
  }, [deleteJobMutation, jobId, navigate])

  useEffect(() => {
    if (job?.status === 'completed' && job.transcript && transcript === null) {
      setTranscript(job.transcript)
      setMinutesPhase('working')
    }
  }, [job, transcript])

  const displayTitle = useMemo(
    () => job?.title ?? titleFromFilename(job?.audio.filename ?? ''),
    [job],
  )

  useEffect(() => {
    if (!transcript || minutesPhase !== 'working') return
    const timer = setTimeout(() => {
      try {
        setMinutes(buildMinutes(transcript, displayTitle))
      } catch (err: unknown) {
        console.error('Minutes generation failed', err)
        setMinutes(fallbackMinutes(displayTitle))
      }
      setMinutesPhase('done')
    }, 350)
    return () => clearTimeout(timer)
  }, [transcript, minutesPhase, displayTitle])

  const correctWords = useCallback(
    (covered: { segment: number; word: number }[], text: string) => {
      if (!transcript || covered.length === 0) return
      const first = covered[0]
      if (!transcript.segments[first.segment]) return

      const newWords = text
        .split(/\s+/)
        .filter(Boolean)
        .map((t) => ({ text: t, confidence: 1, corrected: true, punctuation: null }))
      const coveredKeys = new Set(covered.map((c) => `${c.segment}:${c.word}`))
      const affected = new Set(covered.map((c) => c.segment))

      const toText = (words: { text: string; punctuation?: string | null }[]) =>
        words.map((w) => w.text + (w.punctuation ?? '')).join(' ')

      const segments = transcript.segments.map((s, si) => {
        if (!affected.has(si)) return s
        const words = s.words.filter((_, wi) => !coveredKeys.has(`${si}:${wi}`))
        return { ...s, words, text: toText(words) }
      })
      const target = segments[first.segment]
      target.words.splice(first.word, 0, ...newWords)
      target.text = toText(target.words)

      const updated: Transcript = { ...transcript, segments }
      setTranscript(updated)
      try {
        setMinutes(buildMinutes(updated, displayTitle))
      } catch {
        // keep the previous minutes if regeneration fails
      }
      save.mutate(updated)
    },
    [transcript, job, save, displayTitle],
  )

  const handleRenameTitle = useCallback(
    (rawTitle: string) => {
      setRenameError(null)
      rename.mutate(rawTitle.trim(), {
        onError: (err: unknown) => {
          setRenameError(
            err instanceof Error
              ? err.message
              : 'Could not save the title.',
          )
        },
      })
    },
    [rename],
  )

  const handleRenameSpeaker = useCallback(
    (label: string, name: string) => {
      saveSpeakers.mutate({ [label]: name.trim() })
    },
    [saveSpeakers],
  )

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
        onRetry={() => {
          queryClient.removeQueries({ queryKey: ['job', jobId] })
          navigate({ to: '/' })
        }}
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

  if (job.status === 'completed' && transcript && minutes && minutesPhase === 'done') {
    return (
       <WorkspaceView
        job={job}
        minutes={minutes}
        transcript={transcript}
        onCorrectWords={correctWords}
        onRenameTitle={handleRenameTitle}
        onRenameSpeaker={handleRenameSpeaker}
        onDeleteWorkspace={handleDeleteWorkspace}
        isDeletingWorkspace={deleteJobMutation.isPending}
        renameError={renameError}
        aiEnabled={appConfig.aiEnabled}
        aiTemplates={appConfig.aiTemplates}
      />
    )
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

function fallbackMinutes(title: string): MeetingMinutes {
  return {
    title,
    date: null,
    durationMs: null,
    language: null,
    participants: [],
    discussionPoints: [],
    decisions: [],
    actionItems: [],
    conclusions: [],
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
            <Button size="lg" onClick={onRetry} loading={retrying}>
              {!retrying && <RefreshCcw className="size-4" aria-hidden />}
              {retryLabel}
            </Button>
            {retryable && (
              <Link
                to="/"
                className="rounded-full border border-desk-line px-5 py-3 text-sm font-medium text-desk-400 transition-colors hover:bg-white/5 hover:text-white"
              >
                New transcript
              </Link>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
