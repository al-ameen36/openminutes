#!/bin/bash
# Builds the production output with Infisical secrets, then serves it
# with LLM/transcription endpoints pointed at the local stub server.
#
# The Nitro dev worker (used by `vite dev`) has a known cold-start race
# (nitrojs/nitro#4295) where the SSR environment never becomes available.
# Testing against the production build avoids this entirely.
set -euo pipefail

echo "[dev-server] building production output..."
infisical run --env=dev -- pnpm build

echo "[dev-server] starting production server on port 3000..."
infisical run --env=dev -- bash -c '
  export DEPLOYMENT_TYPE=test
  export SPEECHMATICS_API_KEY=dummy
  export OPENAI_API_KEY=dummy
  export SPEECHMATICS_BASE_URL=http://localhost:9999
  export OPENAI_BASE_URL=http://localhost:9999/v1
  exec node .output/server/index.mjs
'
