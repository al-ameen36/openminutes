import { createServerFn } from '@tanstack/react-start'

import { config } from './config'
import { listAiTemplates } from './templates'

export const getAppConfig = createServerFn({ method: 'GET' }).handler(() => ({
  maxUploadBytes: config.uploads.maxBytes,
  /** Whether LLM-generated minutes are available (OPENAI_API_KEY set). */
  aiEnabled: Boolean(config.openai.apiKey),
  /** Templates with a bundled Markdown body that can be handed to the LLM. */
  aiTemplates: listAiTemplates().map((template) => template.id),
}))
