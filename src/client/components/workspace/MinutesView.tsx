import { CalendarDays, CornerDownRight, SquareCheck, Users } from 'lucide-react'

import type { MeetingMinutes } from '~/client/minutes/types'
import { cn } from '~/client/lib/format'

export function MinutesView({
  minutes,
  onGoToTranscript,
}: {
  minutes: MeetingMinutes
  onGoToTranscript: (refId: number) => void
}) {
  const nameOf = (label: string | null) => {
    if (!label) return 'Speaker'
    const found = minutes.participants.find((p) => p.label === label)
    return found?.name ?? speakerLabel(label)
  }

  const anyContent =
    minutes.discussionPoints.length > 0 ||
    minutes.decisions.length > 0 ||
    minutes.actionItems.length > 0 ||
    minutes.conclusions.length > 0

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      {anyContent && (
        <>
          {minutes.overview.length > 0 && (
            <Section eyebrow="Overview">
              <ul className="space-y-2">
                {minutes.overview.map((line) => (
                  <li key={line} className="flex gap-3 text-[15px] leading-relaxed text-ink-800">
                    <span aria-hidden className="mt-[0.6em] size-1.5 shrink-0 rounded-full bg-honey-500" />
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
            </Section>
          )}

          {minutes.date && (
            <Section eyebrow="Date">
              <p className="inline-flex items-center gap-2 text-[15px] text-ink-800">
                <CalendarDays className="size-4 text-ink-400" aria-hidden />
                {minutes.date.text}
                {minutes.date.certainty === 'approximate' && (
                  <span className="text-sm text-ink-400">(approximate)</span>
                )}
              </p>
            </Section>
          )}

          {minutes.participants.length > 0 && (
            <Section eyebrow="Participants">
              <div className="flex flex-wrap gap-2">
                {minutes.participants.map((p) => (
                  <span
                    key={p.label}
                    className="inline-flex items-center gap-2 rounded-full border border-paper-300 bg-paper-100 px-3.5 py-1.5 text-sm"
                  >
                    <Users className="size-3.5 text-ink-400" aria-hidden />
                    <span className="font-medium text-ink-950">
                      {p.name ?? speakerLabel(p.label)}
                    </span>
                    {p.name && (
                      <span className="text-xs text-ink-400">{p.label}</span>
                    )}
                  </span>
                ))}
              </div>
            </Section>
          )}

          {minutes.discussionPoints.length > 0 && (
            <Section eyebrow="Key discussion points">
              <ul className="space-y-5">
                {minutes.discussionPoints.map((point) => (
                  <PointRow
                    key={point.id}
                    speaker={nameOf(point.speaker)}
                    text={point.text}
                    onJump={
                      point.refId != null
                        ? () => onGoToTranscript(point.refId!)
                        : undefined
                    }
                  />
                ))}
              </ul>
            </Section>
          )}

          {minutes.decisions.length > 0 && (
            <Section eyebrow="Decisions">
              <ul className="space-y-5">
                {minutes.decisions.map((d) => (
                  <PointRow
                    key={d.id}
                    speaker={nameOf(d.speaker)}
                    text={d.text}
                    marker="decided"
                    onJump={
                      d.refId != null ? () => onGoToTranscript(d.refId!) : undefined
                    }
                  />
                ))}
              </ul>
            </Section>
          )}

          {minutes.actionItems.length > 0 && (
            <Section eyebrow="Action items">
              <ul className="divide-y divide-paper-200 rounded-2xl border border-paper-200 bg-paper-50/60">
                {minutes.actionItems.map((item, i) => (
                  <li
                    key={item.id}
                    className="group flex items-start gap-3 px-5 py-4"
                  >
                    <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-md border border-honey-500/50 text-honey-600">
                      <SquareCheck className="size-3.5" aria-hidden />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[15px] leading-relaxed text-ink-950">
                        {item.task}
                      </p>
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1 rounded-full bg-paper-100 px-2.5 py-0.5 text-xs text-ink-600">
                          <CornerDownRight className="size-3" aria-hidden />
                          {item.owner ?? 'No owner identified'}
                        </span>
                        {item.refId != null && (
                          <button
                            type="button"
                            onClick={() => onGoToTranscript(item.refId!)}
                            className="text-xs text-honey-700 underline decoration-honey-400/40 underline-offset-2 transition-colors hover:text-honey-600"
                          >
                            In transcript
                          </button>
                        )}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </Section>
          )}

          {minutes.conclusions.length > 0 && (
            <Section eyebrow="Conclusions">
              <ul className="space-y-5">
                {minutes.conclusions.map((c) => (
                  <PointRow
                    key={c.id}
                    speaker={nameOf(c.speaker)}
                    text={c.text}
                    marker="summary"
                    onJump={
                      c.refId != null ? () => onGoToTranscript(c.refId!) : undefined
                    }
                  />
                ))}
              </ul>
            </Section>
          )}
        </>
      )}

      {!anyContent && (
        <div className="rounded-2xl border border-dashed border-paper-300 px-6 py-12 text-center">
          <p className="font-display text-xl font-medium text-ink-950">
            No structured content found
          </p>
          <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-ink-500">
            This recording didn't contain anything we could confidently turn into
            decisions, action items or discussion points. The full transcript is
            still available below.
          </p>
        </div>
      )}
    </div>
  )
}

function Section({
  eyebrow,
  children,
}: {
  eyebrow: string
  children: React.ReactNode
}) {
  return (
    <section>
      <h2 className="mb-3 text-[11px] font-semibold uppercase tracking-[0.18em] text-ink-400">
        {eyebrow}
      </h2>
      {children}
    </section>
  )
}

function PointRow({
  speaker,
  text,
  marker,
  onJump,
}: {
  speaker: string
  text: string
  marker?: 'decided' | 'summary'
  onJump?: () => void
}) {
  return (
    <li className="flex gap-3">
      <div className="flex flex-col items-center">
        <span
          className={cn(
            'mt-1 size-2 shrink-0 rounded-full',
            marker === 'decided'
              ? 'bg-leaf-500'
              : marker === 'summary'
                ? 'bg-ink-600'
                : 'bg-honey-500',
          )}
          aria-hidden
        />
        <span className="my-1 w-px flex-1 bg-paper-200" aria-hidden />
      </div>
      <div className="pb-1">
        <p className="text-[15px] leading-relaxed text-ink-950">{text}</p>
        <div className="mt-2 flex items-center gap-3">
          <span className="text-xs font-medium text-ink-500">{speaker}</span>
          {onJump && (
            <button
              type="button"
              onClick={onJump}
              className="text-xs text-honey-700 underline decoration-honey-400/40 underline-offset-2 transition-colors hover:text-honey-600"
            >
              See in transcript
            </button>
          )}
        </div>
      </div>
    </li>
  )
}

function speakerLabel(label: string): string {
  const n = Number.parseInt(label.replace(/\D/g, ''), 10)
  return Number.isFinite(n) ? `Speaker ${n}` : label
}
