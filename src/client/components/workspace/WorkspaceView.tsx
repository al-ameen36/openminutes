import { useMemo, useState } from 'react'
import { AudioLines, CheckCircle2, Clock, FileAudio, Users } from 'lucide-react'
import { Link } from '@tanstack/react-router'

import type { Job, Transcript } from '~/shared/types'
import type { MeetingMinutes } from '~/client/minutes/types'
import { cn, formatBytes, formatMs, languageLabel, titleFromFilename } from '~/client/lib/format'
import { Logo } from '~/client/components/ui/Logo'
import { Badge } from '~/client/components/ui/Badge'
import { MinutesView } from '~/client/components/workspace/MinutesView'
import { TranscriptView } from '~/client/components/workspace/TranscriptView'

type Tab = 'minutes' | 'transcript'

export function WorkspaceView({
  job,
  minutes,
  transcript,
  onCorrectWords,
}: {
  job: Job
  minutes: MeetingMinutes
  transcript: Transcript
  onCorrectWords: (
    covered: { segment: number; word: number }[],
    text: string,
  ) => void
}) {
  const [tab, setTab] = useState<Tab>('minutes')
  const [focusRefId, setFocusRefId] = useState<number | null>(null)

  const meta = useMemo(() => {
    const items: { icon: React.ReactNode; label: string }[] = []
    if (job.audio.durationMs != null)
      items.push({ icon: <Clock className="size-3.5" aria-hidden />, label: formatMs(job.audio.durationMs) })
    items.push({ icon: <FileAudio className="size-3.5" aria-hidden />, label: formatBytes(job.audio.size) })
    if (minutes.participants.length > 0)
      items.push({ icon: <Users className="size-3.5" aria-hidden />, label: `${minutes.participants.length} speaker${minutes.participants.length === 1 ? '' : 's'}` })
    const lang = languageLabel(job.transcript?.language ?? null)
    if (lang) items.push({ icon: <AudioLines className="size-3.5" aria-hidden />, label: lang })
    return items
  }, [job, minutes])

  const goToTranscript = (refId: number) => {
    setTab('transcript')
    setFocusRefId(refId)
  }

  return (
    <div className="min-h-dvh bg-paper-50 text-ink-950">
      <div className="mx-auto max-w-5xl px-6 pb-24 pt-8 sm:px-8">
        <header className="mb-10 flex items-center justify-between">
          <Link to="/" className="transition-opacity hover:opacity-80" aria-label="OpenMinutes home">
            <Logo onDark={false} />
          </Link>
          <Link
            to="/"
            className="rounded-full border border-paper-300 px-4 py-2 text-sm font-medium text-ink-600 transition-colors hover:bg-paper-100 hover:text-ink-950"
          >
            New recording
          </Link>
        </header>

        <div className="fade-up">
          <div className="mb-3 flex items-center gap-2">
            <Badge className="border-leaf-500/30 bg-leaf-500/10 text-leaf-600">
              <CheckCircle2 className="size-3.5" aria-hidden />
              Completed
            </Badge>
            <span className="text-xs text-ink-400">{job.audio.filename}</span>
          </div>

          <h1 className="font-display text-3xl font-medium leading-tight tracking-tight text-ink-950 sm:text-5xl">
            {minutes.title}
          </h1>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            {meta.map((item, i) => (
              <Badge key={i} className="gap-1.5">
                {item.icon}
                {item.label}
              </Badge>
            ))}
          </div>
        </div>

        <nav
          className="mb-10 mt-10 inline-flex rounded-full border border-paper-200 bg-paper-100 p-1"
          aria-label="Workspace sections"
        >
          {(['minutes', 'transcript'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              aria-pressed={tab === t}
              className={cn(
                'rounded-full px-5 py-2 text-sm font-medium transition-colors',
                tab === t
                  ? 'bg-ink-950 text-white shadow-sm'
                  : 'text-ink-500 hover:text-ink-950',
              )}
            >
              {t === 'minutes' ? 'Meeting minutes' : 'Transcript'}
            </button>
          ))}
        </nav>

        {tab === 'minutes' ? (
          <MinutesView minutes={minutes} onGoToTranscript={goToTranscript} />
        ) : (
          <TranscriptView
            transcript={transcript}
            focusRefId={focusRefId}
            onCorrectWords={onCorrectWords}
          />
        )}
      </div>
    </div>
  )
}
