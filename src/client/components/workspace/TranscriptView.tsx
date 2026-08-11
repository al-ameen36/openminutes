import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, ChevronUp, Download, Search } from 'lucide-react'

import type { Transcript } from '~/shared/types'
import { toParagraphs } from '~/client/lib/transcriptModel'
import { cn, formatMs } from '~/client/lib/format'
import { Badge } from '~/client/components/ui/Badge'

type Match = { paraId: number; start: number; end: number }

export function TranscriptView({
  transcript,
  focusRefId,
}: {
  transcript: Transcript
  focusRefId: number | null
}) {
  const paragraphs = useMemo(
    () => toParagraphs(transcript.segments),
    [transcript.segments],
  )
  const [query, setQuery] = useState('')
  const [current, setCurrent] = useState(0)
  const containerRef = useRef<HTMLDivElement>(null)

  const matches = useMemo<Match[]>(() => {
    const q = query.trim().toLowerCase()
    if (!q) return []
    const out: Match[] = []
    paragraphs.forEach((p, pi) => {
      const lower = p.text.toLowerCase()
      let from = 0
      for (;;) {
        const idx = lower.indexOf(q, from)
        if (idx === -1) break
        out.push({ paraId: pi, start: idx, end: idx + q.length })
        from = idx + q.length
      }
    })
    return out
  }, [query, paragraphs])

  useEffect(() => {
    setCurrent(0)
  }, [query])

  useEffect(() => {
    if (focusRefId == null) return
    const target = document.getElementById(`para-${focusRefId}`)
    if (target) {
      target.scrollIntoView({ block: 'center', behavior: 'smooth' })
      target.classList.add('flash-highlight')
      const t = setTimeout(() => target.classList.remove('flash-highlight'), 1600)
      return () => {
        clearTimeout(t)
        target.classList.remove('flash-highlight')
      }
    }
  }, [focusRefId, paragraphs])

  useEffect(() => {
    if (matches.length === 0) return
    const match = matches[Math.min(current, matches.length - 1)]
    const para = document.getElementById(`para-${match.paraId}`)
    para?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [current, matches])

  const goNext = () => setCurrent((c) => (c + 1) % Math.max(1, matches.length))
  const goPrev = () =>
    setCurrent((c) => (c - 1 + matches.length) % Math.max(1, matches.length))

  const downloadTxt = () => {
    const text = paragraphs
      .map((p) => {
        const stamp = formatMs(p.startMs)
        const label = p.speaker ? `${speakerLabel(p.speaker)} ` : ''
        return `${stamp}  ${label}${p.text}`
      })
      .join('\n\n')
    const blob = new Blob([`${transcriptHeader()}\n\n${text}\n`], {
      type: 'text/plain;charset=utf-8',
    })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${(transcript.id || 'transcript').slice(0, 8)}.txt`
    a.click()
    URL.revokeObjectURL(url)
  }

  function transcriptHeader() {
    const stamp = paragraphs.length
      ? `${formatMs(paragraphs[0].startMs)} – ${formatMs(paragraphs[paragraphs.length - 1].endMs)}`
      : ''
    return `OpenMinutes transcript\n${stamp}\n${transcript.source}`
  }

  return (
    <div ref={containerRef} className="mx-auto max-w-3xl">
      <div className="sticky top-0 z-10 -mx-1 mb-6 rounded-2xl border border-paper-200 bg-paper-50/90 p-3 shadow-paper backdrop-blur-sm">
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-400" aria-hidden />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search the transcript…"
              aria-label="Search the transcript"
              className="h-10 w-full rounded-full border border-paper-200 bg-white pl-9 pr-3 text-sm text-ink-950 placeholder:text-ink-400 focus:outline-none focus:ring-2 focus:ring-honey-500/60"
            />
          </div>
          {query && (
            <div className="flex items-center gap-1" aria-live="polite">
              <span className="px-2 text-xs tabular-nums text-ink-500">
                {matches.length === 0
                  ? 'No matches'
                  : `${current + 1} / ${matches.length}`}
              </span>
              <button
                type="button"
                onClick={goPrev}
                disabled={matches.length === 0}
                className="grid size-9 place-items-center rounded-full text-ink-600 transition-colors hover:bg-paper-100 disabled:opacity-40"
                aria-label="Previous match"
              >
                <ChevronUp className="size-4" aria-hidden />
              </button>
              <button
                type="button"
                onClick={goNext}
                disabled={matches.length === 0}
                className="grid size-9 place-items-center rounded-full text-ink-600 transition-colors hover:bg-paper-100 disabled:opacity-40"
                aria-label="Next match"
              >
                <ChevronDown className="size-4" aria-hidden />
              </button>
            </div>
          )}
          <button
            type="button"
            onClick={downloadTxt}
            className="grid size-10 shrink-0 place-items-center rounded-full text-ink-500 transition-colors hover:bg-paper-100 hover:text-ink-950"
            aria-label="Download transcript as text"
            title="Download as .txt"
          >
            <Download className="size-4" aria-hidden />
          </button>
        </div>
      </div>

      {transcript.segments.length === 0 && (
        <div className="rounded-2xl border border-dashed border-paper-300 px-6 py-12 text-center">
          <p className="font-display text-xl font-medium text-ink-950">
            No speech detected
          </p>
          <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-ink-500">
            Speechmatics returned an empty transcript for this recording. The
            audio may have contained no audible speech.
          </p>
        </div>
      )}

      <div className="space-y-8">
        {paragraphs.map((p) => {
          const isFocused = focusRefId === p.id
          return (
            <article
              key={p.id}
              id={`para-${p.id}`}
              className={cn(
                'rounded-2xl transition-shadow',
                isFocused && 'shadow-glow',
              )}
            >
              <div className="mb-1.5 flex items-center gap-3">
                <time className="text-xs tabular-nums text-ink-400">
                  {formatMs(p.startMs)}
                </time>
                {p.speaker && (
                  <Badge>{speakerLabel(p.speaker)}</Badge>
                )}
              </div>
              <p className="font-display text-[17px] leading-relaxed text-ink-950">
                {highlight(p.text, query, p.id)}
              </p>
            </article>
          )
        })}
      </div>
    </div>
  )
}

function highlight(text: string, query: string, paraId: number) {
  const q = query.trim()
  if (!q) return text
  const lower = text.toLowerCase()
  const needle = q.toLowerCase()
  const parts: React.ReactNode[] = []
  let i = 0
  let index = 0
  for (;;) {
    const idx = lower.indexOf(needle, i)
    if (idx === -1) {
      parts.push(text.slice(i))
      break
    }
    if (idx > i) parts.push(text.slice(i, idx))
    parts.push(
      <mark key={`${paraId}-${index++}`} className="rounded-sm bg-honey-300/70 px-0.5 text-ink-950">
        {text.slice(idx, idx + needle.length)}
      </mark>,
    )
    i = idx + needle.length
  }
  return parts
}

function speakerLabel(label: string): string {
  const n = Number.parseInt(label.replace(/\D/g, ''), 10)
  return Number.isFinite(n) ? `Speaker ${n}` : label
}
