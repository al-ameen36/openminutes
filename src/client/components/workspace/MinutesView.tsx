import { useEffect, useRef, useState } from 'react'
import { CalendarDays, Check, Copy, CornerDownRight, Download, FileDown, Sparkles, SquareCheck, Users } from 'lucide-react'

import type { MeetingMinutes } from '~/client/minutes/types'
import { cn, speakerDisplayName } from '~/client/lib/format'
import { EditableSpeakerName } from '~/client/components/ui/EditableSpeakerName'
import {
  MINUTES_TEMPLATES,
  type MinutesTemplateId,
} from '~/client/lib/minutesTemplates'
import {
  EXPORT_FORMATS,
  minutesExportName,
  type ExportFormatId,
} from '~/client/lib/minutesExport'
import { generateAiMinutes, type GeneratedMinutes } from '~/client/lib/api'
import { buildMarkdownDocxBlob } from '~/client/lib/minutesDocx'
import { markdownToHtml } from '~/client/lib/markdown'

export function MinutesView({
  minutes,
  speakerNames,
  onRenameSpeaker,
  onGoToTranscript,
  aiEnabled = false,
  aiTemplates = [],
  jobId,
}: {
  minutes: MeetingMinutes
  speakerNames: Record<string, string>
  onRenameSpeaker: (label: string, name: string) => void
  onGoToTranscript: (refId: number) => void
  aiEnabled?: boolean
  aiTemplates?: string[]
  jobId?: string
}) {
  const [menuOpen, setMenuOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!menuOpen) return
    const dismiss = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false)
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false)
    }
    document.addEventListener('mousedown', dismiss)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', dismiss)
      document.removeEventListener('keydown', onKey)
    }
  }, [menuOpen])

  const download = async (template: MinutesTemplateId, format: ExportFormatId) => {
    const fmt = EXPORT_FORMATS.find((f) => f.id === format)
    if (!fmt) return
    const blob = await fmt.build({ template, minutes, speakerNames })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = minutesExportName(minutes, format)
    a.click()
    URL.revokeObjectURL(url)
    setMenuOpen(false)
  }

  const [aiState, setAiState] = useState<
    Record<string, { loading: boolean; result: GeneratedMinutes | null; error: string | null }>
  >({})

  const generateAi = async (template: string) => {
    if (!jobId) return
    setAiState((s) => ({ ...s, [template]: { loading: true, result: null, error: null } }))
    try {
      const result = await generateAiMinutes(jobId, template)
      setAiState((s) => ({ ...s, [template]: { loading: false, result, error: null } }))
    } catch (err) {
      setAiState((s) => ({
        ...s,
        [template]: {
          loading: false,
          result: null,
          error: err instanceof Error ? err.message : 'Could not generate minutes.',
        },
      }))
    }
  }

  const copyAi = (template: string) => {
    const content = aiState[template]?.result?.content
    if (!content) return
    void navigator.clipboard?.writeText(content)
  }

  const downloadAi = async (template: string) => {
    const content = aiState[template]?.result?.content
    if (!content) return
    const blob = await buildMarkdownDocxBlob(content)
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = minutesExportName(minutes, 'docx')
    a.click()
    URL.revokeObjectURL(url)
  }

  const nameOf = (label: string | null) => {
    if (!label) return 'Speaker'
    const found = minutes.participants.find((p) => p.label === label)
    return speakerDisplayName(label, speakerNames, found?.name)
  }

  const anyContent =
    minutes.discussionPoints.length > 0 ||
    minutes.decisions.length > 0 ||
    minutes.actionItems.length > 0 ||
    minutes.conclusions.length > 0

  return (
    <div className="mx-auto max-w-2xl space-y-8">
      <div className="flex items-center justify-between">
        <p className="text-xs text-desk-500">
          Download as HTML or Word.
        </p>

        <div ref={menuRef} className="relative">
          <button
            type="button"
            onClick={() => setMenuOpen((open) => !open)}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            className="inline-flex items-center gap-2 rounded-full border border-desk-line bg-white/5 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-white/10"
          >
            <Download className="size-4" aria-hidden />
            Download
          </button>

          {menuOpen && (
            <div
              role="menu"
              className="absolute right-0 top-11 z-30 w-72 rounded-2xl border border-desk-line bg-desk-800 p-1.5 shadow-raise"
            >
              {MINUTES_TEMPLATES.map((template) => (
                <div
                  key={template.id}
                  role="menuitem"
                  className="flex items-center gap-3 rounded-xl px-3 py-2.5 transition-colors hover:bg-white/5"
                >
                  <span className="grid size-7 shrink-0 place-items-center rounded-lg border border-desk-line text-desk-400">
                    <Check className="size-4" aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-white">
                      {template.label}
                    </span>
                    <span className="mt-0.5 block text-xs leading-relaxed text-desk-400">
                      {template.description}
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1.5">
                    {EXPORT_FORMATS.map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => download(template.id, f.id)}
                        className="rounded-lg border border-desk-line px-2.5 py-1.5 text-xs font-medium text-white transition-colors hover:border-leaf-500/40 hover:text-leaf-500"
                      >
                        {f.label}
                      </button>
                    ))}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {aiEnabled && aiTemplates.length > 0 && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-[11px] font-semibold uppercase tracking-[0.18em] text-desk-500">
                Generate with AI
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-desk-400">
                Draft the minutes with an LLM instead of the deterministic
                extractor. The transcript and the template are sent to the
                configured OpenAI-compatible endpoint.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {aiTemplates.map((template) => {
                const state = aiState[template]
                const label =
                  MINUTES_TEMPLATES.find((t) => t.id === template)?.label ?? template
                return (
                  <span key={template} className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void generateAi(template)}
                      disabled={state?.loading}
                      className="inline-flex items-center gap-2 rounded-full border border-honey-400/40 bg-honey-400/10 px-4 py-2 text-sm font-medium text-honey-300 transition-colors hover:bg-honey-400/20 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      <Sparkles className="size-4" aria-hidden />
                      {state?.loading ? 'Generating…' : `Generate ${label}`}
                    </button>
                    {state?.result && (
                      <>
                        <button
                          type="button"
                          onClick={() => copyAi(template)}
                          title="Copy as markdown"
                          className="grid size-9 place-items-center rounded-full border border-desk-line text-desk-400 transition-colors hover:bg-white/5 hover:text-white"
                        >
                          <Copy className="size-4" aria-hidden />
                        </button>
                        <button
                          type="button"
                          onClick={() => void downloadAi(template)}
                          title="Download as .docx"
                          className="grid size-9 place-items-center rounded-full border border-desk-line text-desk-400 transition-colors hover:bg-white/5 hover:text-white"
                        >
                          <FileDown className="size-4" aria-hidden />
                        </button>
                      </>
                    )}
                  </span>
                )
              })}
            </div>
          </div>

          {aiTemplates.map((template) => {
            const state = aiState[template]
            if (!state?.result && !state?.error) return null
            const label =
              MINUTES_TEMPLATES.find((t) => t.id === template)?.label ?? template
            return (
              <div
                key={template}
                className="overflow-hidden rounded-2xl border border-desk-line bg-white/[0.03]"
              >
                <div className="flex items-center justify-between border-b border-desk-line px-4 py-2.5">
                  <span className="text-xs font-medium text-desk-400">
                    AI draft · {label}
                  </span>
                  {state.result && (
                    <span className="text-[11px] text-desk-500">
                      model: {state.result.model}
                    </span>
                  )}
                </div>
                {state.error ? (
                  <p className="px-4 py-3 text-sm text-berry-400">{state.error}</p>
                ) : (
                  <div
                    className="ai-draft max-h-[28rem] overflow-auto px-4 py-3 text-[13.5px] leading-relaxed text-white/85"
                    dangerouslySetInnerHTML={{
                      __html: markdownToHtml(state.result!.content),
                    }}
                  />
                )}
              </div>
            )
          })}
        </section>
      )}

      {anyContent && (
        <>
          {minutes.date && (
            <Section eyebrow="Date">
              <p className="inline-flex items-center gap-2 text-[15px] text-white/85">
                <CalendarDays className="size-4 text-desk-500" aria-hidden />
                {minutes.date.text}
                {minutes.date.certainty === 'approximate' && (
                  <span className="text-sm text-desk-500">(approximate)</span>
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
                    className="inline-flex items-center gap-2 rounded-full border border-desk-line bg-white/5 px-3.5 py-1.5 text-sm"
                  >
                    <Users className="size-3.5 text-desk-500" aria-hidden />
                    <EditableSpeakerName
                      name={speakerDisplayName(p.label, speakerNames, p.name)}
                      onSave={(name) => onRenameSpeaker(p.label, name)}
                    />
                    <span className="text-xs text-desk-500">{p.label}</span>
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
              <ul className="divide-y divide-desk-line rounded-2xl border border-desk-line bg-white/[0.03]">
                {minutes.actionItems.map((item) => (
                  <li
                    key={item.id}
                    className="group flex items-start gap-3 px-5 py-4"
                  >
                    <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-md border border-honey-400/50 text-honey-300">
                      <SquareCheck className="size-3.5" aria-hidden />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[15px] leading-relaxed text-white">
                        {item.task}
                      </p>
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1 rounded-full bg-white/5 px-2.5 py-0.5 text-xs text-desk-400">
                          <CornerDownRight className="size-3" aria-hidden />
                          {item.owner ?? 'No owner identified'}
                        </span>
                        {item.refId != null && (
                          <button
                            type="button"
                            onClick={() => onGoToTranscript(item.refId!)}
                            className="text-xs text-honey-300 underline decoration-honey-400/40 underline-offset-2 transition-colors hover:text-honey-400"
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
        <div className="rounded-2xl border border-dashed border-desk-line px-6 py-12 text-center">
          <p className="font-display text-xl font-medium text-white">
            No structured content found
          </p>
          <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-desk-400">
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
      <h2 className="mb-3 text-[11px] font-semibold uppercase tracking-[0.18em] text-desk-500">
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
                ? 'bg-desk-500'
                : 'bg-honey-500',
          )}
          aria-hidden
        />
        <span className="my-1 w-px flex-1 bg-desk-line" aria-hidden />
      </div>
      <div className="pb-1">
        <p className="text-[15px] leading-relaxed text-white">{text}</p>
        <div className="mt-2 flex items-center gap-3">
          <span className="text-xs font-medium text-desk-400">{speaker}</span>
          {onJump && (
            <button
              type="button"
              onClick={onJump}
              className="text-xs text-honey-300 underline decoration-honey-400/40 underline-offset-2 transition-colors hover:text-honey-400"
            >
              See in transcript
            </button>
          )}
        </div>
      </div>
    </li>
  )
}
