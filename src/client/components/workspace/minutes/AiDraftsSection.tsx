import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Copy, FileDown, FileText, RefreshCcw } from 'lucide-react';

import { cn } from '~/client/lib/format';
import { MINUTES_TEMPLATES } from '~/client/lib/minutesTemplates';
import { markdownToHtml } from '~/client/lib/markdown';

import type { AiTemplateState } from './useAiMinutes';

/* ── TemplateMenu ("Use template" dropdown picker) ──────────────────── */

export function TemplateMenu({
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
  const [tplOpen, setTplOpen] = useState(false);
  const tplRef = useRef<HTMLDivElement>(null);

  /* Dismiss template menu on click-outside / Escape */
  useEffect(() => {
    if (!tplOpen) return;
    const dismiss = (e: MouseEvent) => {
      if (tplRef.current && !tplRef.current.contains(e.target as Node)) {
        setTplOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setTplOpen(false);
    };
    document.addEventListener('mousedown', dismiss);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', dismiss);
      document.removeEventListener('keydown', onKey);
    };
  }, [tplOpen]);

  return (
    <div ref={tplRef} className="relative">
      <button
        type="button"
        onClick={() => setTplOpen((o) => !o)}
        disabled={anyLoading}
        aria-haspopup="menu"
        aria-expanded={tplOpen}
        title="Generate minutes from a prewritten template"
        className="inline-flex items-center gap-2 rounded-full border border-desk-line px-4 py-2 text-sm font-medium text-desk-300 transition-colors hover:bg-white/5 hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
      >
        {anyLoading ? (
          <>
            <RefreshCcw className="size-4 animate-spin" aria-hidden />
            Generating…
          </>
        ) : (
          <>
            <FileText className="size-4" aria-hidden />
            Use template
            <ChevronDown
              className={cn('size-3.5 transition-transform', tplOpen && 'rotate-180')}
              aria-hidden
            />
          </>
        )}
      </button>

      {tplOpen && (
        <div
          role="menu"
          className="absolute left-0 top-11 z-30 w-72 rounded-2xl border border-desk-line bg-desk-800 p-1.5 shadow-raise"
        >
          {aiTemplates.map((id) => {
            const tpl = MINUTES_TEMPLATES.find((t) => t.id === id);
            const state = aiState[id];
            const alreadyGenerated = !!state?.result;
            return (
              <button
                key={id}
                type="button"
                role="menuitem"
                disabled={state?.loading}
                onClick={() => {
                  onGenerate(id);
                  setTplOpen(false);
                }}
                className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-white/5 disabled:opacity-50"
              >
                <span
                  className={cn(
                    'grid size-7 shrink-0 place-items-center rounded-lg border text-desk-400',
                    alreadyGenerated
                      ? 'border-leaf-500/40 bg-leaf-500/10 text-leaf-500'
                      : 'border-desk-line',
                  )}
                >
                  {alreadyGenerated ? (
                    <Check className="size-4" aria-hidden />
                  ) : (
                    <FileText className="size-3.5" aria-hidden />
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium text-white">{tpl?.label ?? id}</span>
                  <span className="mt-0.5 block text-xs leading-relaxed text-desk-400">
                    {tpl?.description}
                    {alreadyGenerated && <span className="ml-1 text-leaf-500">· Re-generate</span>}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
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
            className="overflow-hidden rounded-2xl border border-desk-line bg-white/[0.03]"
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
