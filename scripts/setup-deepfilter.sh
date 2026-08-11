#!/usr/bin/env bash
# Downloads the `deep-filter` binary and the DeepFilterNet3 model needed for
# optional audio cleaning (AUDIO_ENHANCE=true), then writes the required env
# vars into your .env file.
#
# Requirements: curl (for downloads) and ffmpeg (used at runtime to decode
# uploads into 48 kHz WAV).
#
# Customize the .env path with ENV_FILE, e.g.:
#   ENV_FILE=.env.local bash scripts/setup-deepfilter.sh
set -euo pipefail

VERSION="0.5.6"
BASE="https://github.com/Rikorose/DeepFilterNet/releases/download/v${VERSION}"
MODEL_URL="https://github.com/Rikorose/DeepFilterNet/raw/main/models/DeepFilterNet3_onnx.tar.gz"

DEEPFILTER_DIR="${DEEPFILTER_DIR:-$HOME/.local/share/openminutes/deepfilter}"
ENV_FILE="${ENV_FILE:-$PWD/.env}"
mkdir -p "$DEEPFILTER_DIR" "$(dirname "$ENV_FILE")"

case "$(uname -s):$(uname -m)" in
  Linux:x86_64) asset="deep-filter-${VERSION}-x86_64-unknown-linux-musl" ;;
  Linux:aarch64) asset="deep-filter-${VERSION}-aarch64-unknown-linux-gnu" ;;
  Darwin:x86_64) asset="deep-filter-${VERSION}-x86_64-apple-darwin" ;;
  Darwin:arm64) asset="deep-filter-${VERSION}-aarch64-apple-darwin" ;;
  *)
    echo "Unsupported platform: $(uname -s)/$(uname -m)" >&2
    exit 1
    ;;
esac

echo "Downloading deep-filter ${VERSION} ($asset)…"
curl -fL "${BASE}/${asset}" -o "$DEEPFILTER_DIR/deep-filter"
chmod +x "$DEEPFILTER_DIR/deep-filter"

echo "Downloading DeepFilterNet3 model (large)…"
curl -fL "$MODEL_URL" -o "$DEEPFILTER_DIR/DeepFilterNet3_onnx.tar.gz"

# Writes/refreshes KEY=VALUE in $ENV_FILE. Newlines are guaranteed so a file
# missing a trailing newline can never merge two lines together, and re-runs
# replace the old value instead of creating duplicates.
upsert_env() {
  local key=$1 value=$2
  local tmp="${ENV_FILE}.tmp"
  if [ -f "$ENV_FILE" ]; then
    grep -v "^${key}=" "$ENV_FILE" > "$tmp" || true
  else
    : > "$tmp"
  fi
  if [ -s "$tmp" ] && [ "$(tail -c 1 "$tmp")" != "" ]; then
    echo >> "$tmp"
  fi
  printf '%s=%s\n' "$key" "$value" >> "$tmp"
  mv "$tmp" "$ENV_FILE"
}

upsert_env AUDIO_ENHANCE true
upsert_env DEEPFILTER_BIN "$DEEPFILTER_DIR/deep-filter"
upsert_env DEEPFILTER_MODEL "$DEEPFILTER_DIR/DeepFilterNet3_onnx.tar.gz"

cat <<EOF

Done. Wrote to $ENV_FILE:

AUDIO_ENHANCE=true
DEEPFILTER_BIN=$DEEPFILTER_DIR/deep-filter
DEEPFILTER_MODEL=$DEEPFILTER_DIR/DeepFilterNet3_onnx.tar.gz

Restart the server for the new settings to take effect.
EOF