import { StrictMode, startTransition } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { StartClient } from '@tanstack/react-start/client';

import { getAppConfig } from './server/appConfig';
import { initClientAnalytics } from './client/analytics';

void getAppConfig()
  .then((config) => initClientAnalytics(config.deploymentType))
  .catch(() => {
    // Config unreachable at boot: default to the conservative 'test' mode so
    // analytics never fire without an explicit go-ahead.
    initClientAnalytics('test');
  });

startTransition(() => {
  hydrateRoot(
    document,
    <StrictMode>
      <StartClient />
    </StrictMode>,
  );
});
