import { createServerFn } from '@tanstack/react-start'

import { config } from './config'

export const getAppConfig = createServerFn({ method: 'GET' }).handler(() => ({
  maxUploadBytes: config.uploads.maxBytes,
}))
