import { useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { getCoachingAdvice, getLiveInsights, type LiveInsight } from '~/client/lib/api';
import { track } from '~/client/analytics';

const INSIGHT_DEBOUNCE_MS = 10_000;
const VALIDATION_ERROR = 'Please describe your meeting goal in at least 10 characters.';

export function useAiCoach() {
  const [insights, setInsights] = useState<LiveInsight[]>([]);
  const [validationError, setValidationError] = useState<string | null>(null);
  const lastRequestAtRef = useRef(0);

  const coaching = useMutation({
    mutationFn: (input: { goal: string; context?: string }) =>
      getCoachingAdvice(input.goal, input.context),
    onSuccess: (_advice, variables) => {
      track('coaching_requested', { goalLength: variables.goal.length });
    },
  });

  const insightsMutation = useMutation({
    mutationFn: (input: { transcriptChunk: string; meetingGoal?: string }) =>
      getLiveInsights(input),
    // Insights are an enhancement — merge fresh items in and fail silently.
    onSuccess: ({ insights: fresh }) => {
      setInsights((prev) => {
        const seen = new Set(prev.map((i) => i.text));
        return [...prev, ...fresh.filter((i) => !seen.has(i.text))];
      });
    },
  });

  function requestCoaching(goal: string, context?: string) {
    if (!goal.trim() || goal.trim().length < 10) {
      setValidationError(VALIDATION_ERROR);
      return;
    }
    setValidationError(null);
    coaching.mutate({ goal, context });
  }

  function requestInsights(transcriptChunk: string, meetingGoal?: string) {
    if (insightsMutation.isPending || Date.now() - lastRequestAtRef.current < INSIGHT_DEBOUNCE_MS) {
      return;
    }
    lastRequestAtRef.current = Date.now();
    insightsMutation.mutate({ transcriptChunk, meetingGoal });
  }

  function reset() {
    setInsights([]);
    setValidationError(null);
    lastRequestAtRef.current = 0;
    coaching.reset();
    insightsMutation.reset();
  }

  return {
    /** Raw mutation (house style); use `.data` for the advice itself. */
    coaching,
    advice: coaching.data ?? null,
    coachingLoading: coaching.isPending,
    coachingError:
      validationError ?? (coaching.error instanceof Error ? coaching.error.message : null),
    requestCoaching,
    insights,
    insightsLoading: insightsMutation.isPending,
    requestInsights,
    reset,
  };
}
