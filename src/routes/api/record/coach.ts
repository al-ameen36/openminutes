import { createFileRoute } from '@tanstack/react-router';
import { authorize } from '~/server/auth';
import { config } from '~/server/config';
import { getOpenAI, toLlmError, type ChatMessage } from '~/server/llm';
import { apiError } from '~/server/http';

export const Route = createFileRoute('/api/record/coach')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const auth = await authorize(request, config.rateLimit.transcribe);
        if (auth instanceof Response) return auth;

        if (!config.openai.apiKey) {
          return apiError(503, 'unavailable', 'AI coaching is not configured on this server.');
        }

        let body: { goal: string; context?: string };
        try {
          body = (await request.json()) as typeof body;
        } catch {
          return apiError(400, 'invalid_body', 'Could not read the request body.');
        }

        if (!body.goal || body.goal.trim().length < 10) {
          return apiError(
            400,
            'invalid_goal',
            'Please describe your meeting goal in at least 10 characters.',
          );
        }

        const systemPrompt = `You are an expert meeting coach. Given a user's goal for an upcoming meeting, provide structured coaching advice.

Return ONLY a valid JSON object matching this structure (no markdown, no code fences):
{
  "approach": "2-3 sentence strategic approach",
  "suggestedQuestions": ["question 1", "question 2", "question 3", "question 4", "question 5", "question 6", "question 7"],
  "talkingPoints": ["point 1", "point 2", "point 3", "point 4", "point 5"],
  "risks": ["risk 1", "risk 2", "risk 3"]
}`;

        const userPrompt = `Meeting Goal: ${body.goal.trim()}${body.context ? `\n\nContext: ${body.context.trim()}` : ''}`;

        const messages: ChatMessage[] = [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ];

        try {
          const completion = await getOpenAI().chat.completions.create({
            model: config.openai.model,
            temperature: 0.4,
            response_format: { type: 'json_object' },
            messages,
          });

          const content = completion.choices[0]?.message?.content;
          if (!content) {
            return apiError(
              502,
              'empty_response',
              'The coaching service returned an empty result.',
            );
          }

          let parsed: unknown;
          try {
            parsed = JSON.parse(content);
          } catch {
            return apiError(
              502,
              'invalid_response',
              'The coaching service returned an unreadable result.',
            );
          }

          const advice = parsed as {
            approach?: string;
            suggestedQuestions?: string[];
            talkingPoints?: string[];
            risks?: string[];
          };

          if (
            !advice.approach ||
            !Array.isArray(advice.suggestedQuestions) ||
            !Array.isArray(advice.talkingPoints) ||
            !Array.isArray(advice.risks)
          ) {
            return apiError(
              502,
              'invalid_response',
              'The coaching service returned an incomplete result.',
            );
          }

          return Response.json({
            approach: advice.approach,
            suggestedQuestions: advice.suggestedQuestions.slice(0, 7),
            talkingPoints: advice.talkingPoints.slice(0, 5),
            risks: advice.risks.slice(0, 3),
          });
        } catch (err) {
          throw toLlmError(err);
        }
      },
    },
  },
});
