#!/bin/bash
# Builds the production output, then serves it with LLM/transcription
# endpoints pointed at the local stub server.
#
# The Nitro dev worker (used by `vite dev`) has a known cold-start race
# (nitrojs/nitro#4295) where the SSR environment never becomes available.
# Testing against the production build avoids this entirely.
set -euo pipefail

echo "[dev-server] building production output..."
pnpm build

echo "[dev-server] starting production server on port 3001..."
export PORT=3001
export DEPLOYMENT_TYPE=test
export SPEECHMATICS_API_KEY=dummy
export OPENAI_API_KEY=dummy
export SPEECHMATICS_BASE_URL=http://localhost:9999
export OPENAI_BASE_URL=http://localhost:9999/v1
node .output/server/index.mjs &
SERVER_PID=$!

# Playwright's webServer url probe treats ANY response as ready, including the
# 503 the health endpoint returns while Supabase is still cold. Gate on real
# health so specs never start against a half-up stack.
echo "[dev-server] waiting for /api/health..."
for i in $(seq 1 60); do
  if curl -sf http://localhost:3001/api/health > /dev/null 2>&1; then
    echo "[dev-server] healthy after ${i}s"
    break
  fi
  if ! kill -0 "$SERVER_PID" 2>/dev/null; then
    echo "[dev-server] server process died during startup" >&2
    exit 1
  fi
  sleep 1
done

if ! curl -sf http://localhost:3001/api/health > /dev/null 2>&1; then
  echo "[dev-server] server did not become healthy in time" >&2
  kill "$SERVER_PID" 2>/dev/null || true
  exit 1
fi

# Stay in the foreground for as long as the server lives.
wait "$SERVER_PID"
