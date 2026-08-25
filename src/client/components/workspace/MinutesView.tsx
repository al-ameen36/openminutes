import { AlertTriangle, CornerDownRight, RefreshCcw, SquareCheck } from 'lucide-react';

import type { MeetingMinutes } from '~/shared/types';
import { cn, speakerDisplayName } from '~/client/lib/format';

import { useAiMinutes } from './minutes/useAiMinutes';
import { AiDraftsSection, TemplateSheet } from './minutes/AiDraftsSection';
import type { AiTemplateState } from './minutes/useAiMinutes';
import { Section, PointRow } from './minutes/Section';

export function MinutesView({
  minutes,
  speakerNames,
  onGoToTranscript,
  aiEnabled = false,
  aiTemplates = [],
  jobId,
  shareToken,
  structuredMinutesStale = false,
  structuredMinutesLoading = false,
  structuredMinutesError = null,
  onGenerateStructured,
}: {
  minutes: MeetingMinutes;
  speakerNames: Record<string, string>;
  onGoToTranscript: (refId: number) => void;
  aiEnabled?: boolean;
  aiTemplates?: string[];
  jobId?: string;
  /** When present, AI minutes are generated through the shared-workspace API. */
  shareToken?: string;
  structuredMinutesStale?: boolean;
  structuredMinutesLoading?: boolean;
  structuredMinutesError?: string | null;
  onGenerateStructured?: () => void;
}) {
  const ai = useAiMinutes(aiTemplates, jobId, minutes, shareToken);

  const nameOf = (label: string | null) => {
    if (!label) return 'Speaker';
    const found = minutes.participants.find((p) => p.label === label);
    return speakerDisplayName(label, speakerNames, found?.name);
  };

  const anyContent =
    minutes.discussionPoints.length > 0 ||
    minutes.decisions.length > 0 ||
    minutes.actionItems.length > 0 ||
    minutes.conclusions.length > 0;

  return (
    <div className="mx-auto max-w-md space-y-8">
      {aiEnabled && (
        <div data-tour="workspace-ai">
          <InsightsBar
            hasContent={anyContent}
            stale={structuredMinutesStale}
            loading={structuredMinutesLoading}
            error={structuredMinutesError}
            onGenerate={onGenerateStructured}
            aiTemplates={aiTemplates}
            aiState={ai.aiState}
            aiLoading={ai.anyLoading}
            onUseTemplate={(t) => void ai.generateAi(t)}
          />
        </div>
      )}

      {aiEnabled && aiTemplates.length > 0 && (
        <AiDraftsSection
          aiTemplates={aiTemplates}
          aiState={ai.aiState}
          copiedId={ai.copiedId}
          onCopy={ai.copyAi}
          onDownload={(t) => void ai.downloadAi(t)}
        />
      )}

      {anyContent && (
        <>
          {minutes.discussionPoints.length > 0 && (
            <Section eyebrow="Key discussion points">
              <ul className="space-y-5">
                {minutes.discussionPoints.map((point) => (
                  <PointRow
                    key={point.id}
                    speaker={nameOf(point.speaker)}
                    text={point.text}
                    onJump={point.refId != null ? () => onGoToTranscript(point.refId!) : undefined}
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
                    onJump={d.refId != null ? () => onGoToTranscript(d.refId!) : undefined}
                  />
                ))}
              </ul>
            </Section>
          )}

          {minutes.actionItems.length > 0 && (
            <Section eyebrow="Action items">
              <div className="overflow-hidden rounded-2xl border border-white/10 bg-white/[0.05] backdrop-blur-xl">
                <ul className="divide-y divide-white/10">
                  {minutes.actionItems.map((item) => (
                    <li key={item.id} className="group flex items-start gap-3 px-5 py-4">
                      <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-400">
                        <SquareCheck className="size-3.5" aria-hidden />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm leading-relaxed text-slate-200">{item.task}</p>
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.05] px-2.5 py-0.5 text-xs text-slate-400">
                            <CornerDownRight className="size-3" aria-hidden />
                            {item.owner ?? 'No owner identified'}
                          </span>
                          {item.refId != null && (
                            <button
                              type="button"
                              onClick={() => onGoToTranscript(item.refId!)}
                              className="text-xs text-rose-400 underline decoration-rose-400/40 underline-offset-2 transition-colors hover:text-rose-300"
                            >
                              In transcript
                            </button>
                          )}
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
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
                    onJump={c.refId != null ? () => onGoToTranscript(c.refId!) : undefined}
                  />
                ))}
              </ul>
            </Section>
          )}
        </>
      )}

      {!anyContent && !aiEnabled && (
        <div className="rounded-2xl border border-dashed border-white/10 px-6 py-12 text-center">
          <p className="font-manrope text-xl font-medium text-white">No structured content found</p>
          <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-slate-400">
            This recording didn't contain anything we could confidently turn into decisions, action
            items or discussion points. The full transcript is still available below.
          </p>
        </div>
      )}
    </div>
  );
}

function InsightsBar({
  hasContent,
  stale,
  loading,
  error,
  onGenerate,
  aiTemplates,
  aiState,
  aiLoading,
  onUseTemplate,
}: {
  hasContent: boolean;
  stale: boolean;
  loading: boolean;
  error: string | null;
  onGenerate: (() => void) | undefined;
  aiTemplates: string[];
  aiState: Record<string, AiTemplateState>;
  aiLoading: boolean;
  onUseTemplate: (template: string) => void;
}) {
  const buttonLabel = loading
    ? 'Generating…'
    : hasContent
      ? 'Regenerate insights'
      : 'Generate insights';

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {onGenerate && (
          <button
            type="button"
            onClick={onGenerate}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-full border border-amber-500/30 bg-amber-500/10 px-4 py-2 text-sm font-medium text-amber-300 backdrop-blur-xl transition-all duration-300 hover:bg-amber-500/20 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <RefreshCcw className={cn('size-4', loading && 'animate-spin')} aria-hidden />
            {buttonLabel}
          </button>
        )}

        {aiTemplates.length > 0 && (
          <TemplateSheet
            aiTemplates={aiTemplates}
            aiState={aiState}
            anyLoading={aiLoading}
            onGenerate={onUseTemplate}
          />
        )}
      </div>

      {stale && !loading && (
        <p className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-300">
          <AlertTriangle className="size-3" aria-hidden />
          Transcript was edited — regenerate for the latest version.
        </p>
      )}
      {error && (
        <p className="rounded-2xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-400">
          {error}
        </p>
      )}
    </section>
  );
}
