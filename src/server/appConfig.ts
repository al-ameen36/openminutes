import { createServerFn } from '@tanstack/react-start';

import { config } from './config';
import { listAiTemplates } from './templates';
import { publicBillingConfig } from './billing';

export const getAppConfig = createServerFn({ method: 'GET' }).handler(() => ({
  maxUploadBytes: config.uploads.maxBytes,
  /** Whether LLM-generated minutes are available (OPENAI_API_KEY set). */
  aiEnabled: Boolean(config.openai.apiKey),
  /** Templates with a bundled Markdown body that can be handed to the LLM. */
  aiTemplates: listAiTemplates().map((template) => template.id),
  /** Supabase account auth. Off until SUPABASE_URL + SUPABASE_PUBLISHABLE_KEY are set. */
  auth: config.supabase.enabled
    ? {
        enabled: true,
        url: config.supabase.url,
        publishableKey: config.supabase.publishableKey,
      }
    : { enabled: false },
  /** Prepaid-credit billing (Flutterwave). Static pricing; balance and the
   * live Naira rate come from GET /api/billing. */
  billing: publicBillingConfig(),
  /** Deployment mode: 'test' | 'beta' | 'live'. Gates client analytics. */
  deploymentType: config.deployment.type,
}));
