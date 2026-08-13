import { useState } from "react";

import type { MeetingMinutes } from "~/shared/types";
import {
  generateAiMinutes,
  generateAiMinutesShared,
  type GeneratedMinutes,
} from "~/client/lib/api";
import { buildMarkdownDocxBlob } from "~/client/lib/minutesDocx";
import { minutesExportName } from "~/client/lib/minutesExport";

export type AiTemplateState = {
  loading: boolean;
  result: GeneratedMinutes | null;
  error: string | null;
};

export function useAiMinutes(
  aiTemplates: string[],
  jobId: string | undefined,
  minutes: MeetingMinutes,
  shareToken?: string,
) {
  const [aiState, setAiState] = useState<Record<string, AiTemplateState>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const anyLoading = aiTemplates.some((t) => aiState[t]?.loading);

  const generatedTemplates = aiTemplates.filter(
    (template) => aiState[template]?.result,
  );

  const hasAnyResult = generatedTemplates.length > 0;

  const generateAi = async (template: string) => {
    if (!jobId && !shareToken) return;
    setAiState((s) => ({
      ...s,
      [template]: { loading: true, result: null, error: null },
    }));
    try {
      const result = shareToken
        ? await generateAiMinutesShared(shareToken, template)
        : await generateAiMinutes(jobId!, template);
      setAiState((s) => ({
        ...s,
        [template]: { loading: false, result, error: null },
      }));
    } catch (err) {
      setAiState((s) => ({
        ...s,
        [template]: {
          loading: false,
          result: null,
          error:
            err instanceof Error ? err.message : "Could not generate minutes.",
        },
      }));
    }
  };

  const copyAi = (template: string) => {
    const content = aiState[template]?.result?.content;
    if (!content) return;
    void navigator.clipboard?.writeText(content);
    setCopiedId(template);
    setTimeout(
      () => setCopiedId((cur) => (cur === template ? null : cur)),
      1500,
    );
  };

  const downloadAi = async (template: string) => {
    const content = aiState[template]?.result?.content;
    if (!content) return;
    const blob = await buildMarkdownDocxBlob(content);
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = minutesExportName(minutes, "docx");
    a.click();
    URL.revokeObjectURL(url);
  };

  return {
    aiState,
    copiedId,
    anyLoading,
    generatedTemplates,
    hasAnyResult,
    generateAi,
    copyAi,
    downloadAi,
  } as const;
}
