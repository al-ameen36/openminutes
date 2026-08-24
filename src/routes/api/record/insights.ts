import { createFileRoute } from '@tanstack/react-router';
import { authorize } from '~/server/auth';
import { config } from '~/server/config';
import { getOpenAI, type ChatMessage } from '~/server/llm';
import { apiError } from '~/server/http';

export const Route = createFileRoute('/api/record/insights')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const auth = await authorize(request, config.rateLimit.transcribe);
        if (auth instanceof Response) return auth;

        if (!config.openai.apiKey) {
          return apiError(503, 'unavailable', 'AI insights are not configured on this server.');
        }

        let body: {
          transcriptChunk: string;
          previousInsights?: Array<{ type: string; text: string }>;
          meetingGoal?: string;
        };
        try {
          body = (await request.json()) as typeof body;
        } catch {
          return apiError(400, 'invalid_body', 'Could not read the request body.');
        }

        if (!body.transcriptChunk || body.transcriptChunk.trim().length < 20) {
          return apiError(400, 'invalid_transcript', 'Transcript chunk too short for analysis.');
        }

        const systemPrompt = `You are an AI meeting assistant analyzing a live transcript. Extract NEW insights since the last analysis.

Return ONLY a valid JSON array of insights (no markdown, no code fences). Each insight:
{
  "type": "action_item" | "decision" | "question" | "commitment" | "blocker" | "follow_up",
  "text": "clear, concise description",
  "speaker": "speaker label if identifiable (S1, S2, etc.) or null",
  "confidence": 0.0-1.0
}

Types:
- action_item: A task someone needs to do
- decision: A choice/conclusion reached
- question: An important question raised (not yet answered)
- commitment: A promise or agreement made
- blocker: An obstacle preventing progress
- follow_up: A suggested question to ask next

Only return insights that are NEW (not in previousInsights). Max 5 insights per call.`;

        const previousContext = body.previousInsights?.length
          ? `\n\nPreviously identified insights (do not repeat):\n${body.previousInsights.map((i) => `- ${i.type}: ${i.text}`).join('\n')}`
          : '';

        const goalContext = body.meetingGoal ? `\n\nMeeting goal context: ${body.meetingGoal}` : '';

        const userPrompt = `Transcript chunk to analyze:\n${body.transcriptChunk.trim()}${previousContext}${goalContext}`;

        const messages: ChatMessage[] = [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ];

        try {
          const completion = await getOpenAI().chat.completions.create({
            model: config.openai.model,
            temperature: 0.2,
            response_format: { type: 'json_object' },
            messages,
          });

          const content = completion.choices[0]?.message?.content;
          if (!content) {
            return Response.json({ insights: [] });
          }

          let parsed: unknown;
          try {
            parsed = JSON.parse(content);
          } catch {
            return Response.json({ insights: [] });
          }

          // Handle both array and { insights: [...] } shapes
          const insights = Array.isArray(parsed)
            ? parsed
            : ((parsed as { insights?: unknown[] })?.insights ?? []);

          type InsightShape = {
            type: string;
            text: string;
            speaker?: string | null;
            confidence?: number;
          };
          const isInsightShape = (v: unknown): v is InsightShape =>
            typeof v === 'object' &&
            v !== null &&
            typeof (v as Record<string, unknown>).type === 'string' &&
            typeof (v as Record<string, unknown>).text === 'string' &&
            ['action_item', 'decision', 'question', 'commitment', 'blocker', 'follow_up'].includes(
              (v as Record<string, unknown>).type as string,
            );

          const validInsights = insights
            .filter(isInsightShape)
            .slice(0, 5)
            .map((i) => ({
              type: i.type as
                | 'action_item'
                | 'decision'
                | 'question'
                | 'commitment'
                | 'blocker'
                | 'follow_up',
              text: i.text,
              speaker: i.speaker ?? null,
              confidence: typeof i.confidence === 'number' ? i.confidence : 0.8,
              timestampMs: Date.now(),
            }));

          return Response.json({ insights: validInsights });
        } catch (err) {
          // Fail silently for insights - don't break the recording flow
          console.error('[record] Insights generation failed:', err);
          return Response.json({ insights: [] });
        }
      },
    },
  },
});
