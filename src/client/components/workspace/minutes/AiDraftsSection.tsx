import { useState } from 'react';
import { Check, Copy, FileDown, FileText, RefreshCcw } from 'lucide-react';

import { cn } from '~/client/lib/format';
import { MINUTES_TEMPLATES } from '~/client/lib/minutesTemplates';
import { markdownToHtml } from '~/client/lib/markdown';

import type { AiTemplateState } from './useAiMinutes';
import { Sheet } from '~/client/components/ui/Sheet';
import { Button } from '~/client/components/ui/Button';

/* ── TemplateSheet ("Use template" bottom/side sheet) ──────────────── */

export function TemplateSheet({
  aiTemplates,
  aiState,
  anyLoading,
  onGenerate,
}: {
  aiTemplates: string[];
  aiState: Record<string, AiTemplateState>;
  anyLoading: boolean;
  onGenerate: (template: string) => void;
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button
        variant="tertiary"
        disabled={anyLoading}
        onClick={() => setOpen(true)}
        title="Generate minutes from a prewritten template"
      >
        {anyLoading ? (
          <>
            <RefreshCcw className="size-4 animate-spin mr-2" aria-hidden />
            Generating…
          </>
        ) : (
          <>
            <FileText className="size-4 mr-2" aria-hidden />
            Use template
          </>
        )}
      </Button>

      <Sheet
        isOpen={open}
        onClose={() => setOpen(false)}
        label="Choose a template"
        size="medium"
        showDragHandle
      >
        <div className="space-y-1">
          {aiTemplates.map((id) => {
            const tpl = MINUTES_TEMPLATES.find((t) => t.id === id);
            const state = aiState[id];
            const alreadyGenerated = !!state?.result;
            return (
              <Button
                key={id}
                variant="tertiary"
                className="w-full justify-start gap-3 rounded-xl px-3 py-2.5 text-left"
                disabled={state?.loading}
                onClick={() => {
                  onGenerate(id);
                  setOpen(false);
                }}
              >
                <span
                  className={cn(
                    'grid size-7 shrink-0 place-items-center rounded-lg border text-desk-400',
                    alreadyGenerated
                      ? 'border-leaf-500/40 bg-leaf-500/10 text-leaf-500'
                      : 'border-outline',
                  )}
                >
                  {alreadyGenerated ? (
                    <Check className="size-4" aria-hidden />
                  ) : (
                    <FileText className="size-3.5" aria-hidden />
                  )}
                </span>
                <div className="min-w-0 flex-1 text-left">
                  <span className="block text-sm font-medium text-on-surface">
                    {tpl?.label ?? id}
                  </span>
                  <span className="mt-0.5 block text-xs leading-relaxed text-label-tertiary">
                    {tpl?.description}
                    {alreadyGenerated && <span className="ml-1 text-tertiary">· Re-generate</span>}
                  </span>
                </div>
              </Button>
            );
          })}
        </div>
      </Sheet>
    </>
  );
}

/* ── AiDraftsSection ─────────────────────────────────────────────── */

export function AiDraftsSection({
  aiTemplates,
  aiState,
  copiedId,
  onCopy,
  onDownload,
}: {
  aiTemplates: string[];
  aiState: Record<string, AiTemplateState>;
  copiedId: string | null;
  onCopy: (template: string) => void;
  onDownload: (template: string) => void;
}) {
  return (
    <section className="space-y-3">
      {/* ── Generated draft cards ── */}
      {aiTemplates.map((template) => {
        const state = aiState[template];
        if (!state?.result && !state?.error) return null;
        const label = MINUTES_TEMPLATES.find((t) => t.id === template)?.label ?? template;
        return (
          <div
            key={template}
            className="overflow-hidden rounded-xl border border-desk-line bg-white/[0.03]"
          >
            <div className="flex items-center justify-between border-b border-desk-line px-4 py-2.5">
              <span className="text-xs font-medium text-desk-400">AI draft · {label}</span>
              <div className="flex items-center gap-2">
                {state.result && (
                  <>
                    <button
                      type="button"
                      onClick={() => onCopy(template)}
                      title={`Copy ${label} as markdown`}
                      className="grid size-7 place-items-center rounded-md text-desk-500 transition-colors hover:bg-white/5 hover:text-white"
                    >
                      {copiedId === template ? (
                        <Check className="size-3.5 text-leaf-500" aria-hidden />
                      ) : (
                        <Copy className="size-3.5" aria-hidden />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => onDownload(template)}
                      title={`Download ${label} as .docx`}
                      className="grid size-7 place-items-center rounded-md text-desk-500 transition-colors hover:bg-white/5 hover:text-white"
                    >
                      <FileDown className="size-3.5" aria-hidden />
                    </button>
                  </>
                )}
                {state.result && (
                  <span className="text-[11px] text-desk-500">model: {state.result.model}</span>
                )}
              </div>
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
        );
      })}
    </section>
  );
}
