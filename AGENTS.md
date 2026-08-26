# AGENTS.md

## Gates

Always run these before finishing a task, in order:

```bash
pnpm typecheck
pnpm lint
pnpm test        # 353 unit tests
pnpm format:check
pnpm build
```

E2E (Playwright) when the change touches auth, billing, or upload flows:
`pnpm test:e2e`. Never commit unless the user asks.

## Conventions

- TypeScript, strict. Biome for formatting — run `pnpm format` if `format:check`
  fails. ESLint for linting.
- Conventional commits (`feat:` `fix:` `chore:` `refactor:`), short scope,
  summary line under 72 chars.
- No code comments unless they explain *why*, not *what*.
- No emoji in code or commits.

## Architecture

- `src/routes/` — file-based routes (pages + `api/*` endpoints), TanStack Router.
- `src/client/` — browser code: `components/`, `auth/` (Supabase session),
  `lib/api.ts` (all fetch calls), `analytics.ts` (Sentry/PostHog).
- `src/server/` — server logic: `config.ts` (env → typed config),
  `auth.ts` (Supabase verification), `store.ts` + `supabaseStore.ts` (local /
  Supabase job persistence), `billing.ts` + `flutterwave.ts` (credits/payments),
  `transcription/` (Speechmatics pipeline), `llm.ts` (minutes).
- `src/shared/` — types and pure logic shared by client and server.
- `supabase/migrations/` — SQL applied via `supabase db push`.

## Key rules

- **Secrets:** never log or commit them. `VITE_*` env vars are public (baked
  into the browser bundle); everything else stays server-side.
- **Env:** every knob is read once in `src/server/config.ts` with a documented
  default. Add new env vars there + in `.env.example`.
- **Security:** all responses pass through `src/server/securityHeaders.ts`
  (CSP, HSTS, etc.). Don't bypass it.
- **Analytics:** Sentry + PostHog are initialized in `src/server/sentry.ts` and
  `src/client/analytics.ts`. `ANALYTICS_SKIP_ACCOUNTS` /
  `VITE_ANALYTICS_SKIP_ACCOUNTS` exclude test accounts — keep both in sync.
- **Billing:** credits are prepaid minutes. Settlement paths: webhook
  (`/api/webhooks/flutterwave`), client resolve (`/api/billing/resolve`), and
  the cron sweep (`/api/billing/sweep`, guarded by `CRON_SECRET`).
- **Audio uploads:** in Supabase mode the browser uploads straight to the
  `audio-uploads` storage bucket (keeps big files off the server), then the
  server cleans them with ffmpeg before transcription.
