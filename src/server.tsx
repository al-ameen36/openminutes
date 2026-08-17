import { createStartHandler, defaultStreamHandler } from '@tanstack/react-start/server';
import type { RequestHandler } from '@tanstack/react-start/server';
import type { Register } from '@tanstack/react-router';

import './server/sentry';
import { captureServerError } from './server/sentry';
import { withSecurityHeaders } from './server/securityHeaders';

const handler = createStartHandler(defaultStreamHandler);

const fetch: RequestHandler<Register> = async (request, opts) => {
  try {
    return withSecurityHeaders(await handler(request, opts));
  } catch (err) {
    captureServerError(err);
    throw err;
  }
};

export default { fetch };
