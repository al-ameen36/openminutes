# openminutes

A meeting-audio workspace: upload a recording, get a transcript you can edit and
retime, share it via a password-protected link, and generate AI minutes.

## Stack

- [TanStack Start](https://tanstack.com/start) (React 19 + Vite + Nitro server)
- **Supabase** — auth, job storage, audio uploads (optional: guest mode works without it)
- **Speechmatics** — audio transcription
- **OpenAI-compatible API** — structured minutes
- **Flutterwave** — prepaid minute credits (billing in NGN)
- **Sentry + PostHog** — error tracking and analytics (optional)

## Quick start

```bash
pnpm install
cp .env.example .env        # fill in at least SPEECHMATICS_API_KEY
pnpm dev                    # http://localhost:3000
```

Without Supabase keys the app runs in guest mode (local job storage). Add
`SUPABASE_URL` + `SUPABASE_PUBLISHABLE_KEY` to enable accounts, cloud storage,
and share links. All settings are documented in `.env.example`.

## Scripts

| Command | What it does |
| --- | --- |
| `pnpm dev` | Run the dev server (port 3000) |
| `pnpm typecheck` | TypeScript, no emit |
| `pnpm lint` | ESLint |
| `pnpm test` | Unit tests (Vitest, 353 tests) |
| `pnpm test:e2e` | Browser tests (Playwright) |
| `pnpm format` / `format:check` | Biome format / check |
| `pnpm build` | Production build (typecheck + Vite + Nitro) |
| `pnpm start` | Run the production build |

Run the gates before pushing: `pnpm typecheck` → `pnpm lint` → `pnpm test` →
`pnpm format:check` → `pnpm build`. CI mirrors this order with concurrency
(cancels outdated runs) and timeouts.

## Database

Supabase migrations live in `supabase/migrations/`. Apply with
`supabase db push`. Running the app without the tables simply uses guest mode.

## Deploy

Ship a single long-lived Node process (transcription runs in-process, so
serverless functions will time out). See `render.yaml` (Render blueprint) or
`Dockerfile`. Requires Node ≥ 22.
