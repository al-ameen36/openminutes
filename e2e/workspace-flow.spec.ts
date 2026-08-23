import { resolve } from 'node:path';

import { expect, test } from '@playwright/test';

import { defaultFixture, seedToursDone, signIn, transcribeFixture } from './helpers';

/**
 * Full happy path: sign in -> upload a recording -> transcribe -> minutes ->
 * share link. This exercises real Supabase auth, Speechmatics transcription and
 * the LLM minutes pipeline, so it only runs when a beta stack is configured:
 *
 *   E2E_EMAIL / E2E_PASSWORD   a confirmed Supabase account (trial credits)
 *   E2E_AUDIO_FIXTURE          optional; defaults to a 3s sine wave. Use a real
 *                              speech clip to get meaningful minutes content.
 *
 * Without those env vars the test skips (CI stays green; the infra-only e2e
 * suite keeps covering the default stack).
 */
test('workspace happy path: sign in, transcribe, minutes, share', async ({ browser }) => {
  const email = process.env.E2E_EMAIL ?? '';
  const password = process.env.E2E_PASSWORD ?? '';
  test.skip(!email || !password, 'set E2E_EMAIL/E2E_PASSWORD to run the full flow');
  test.setTimeout(5 * 60_000);

  const fixture = process.env.E2E_AUDIO_FIXTURE
    ? resolve(process.env.E2E_AUDIO_FIXTURE)
    : defaultFixture();

  const context = await browser.newContext();
  seedToursDone(context);
  const page = await context.newPage();

  await signIn(page, email, password);
  await transcribeFixture(page, fixture);

  // Minutes auto-generate once the transcript lands. Either real insights or
  // the empty state proves the AI run completed.
  await expect
    .poll(
      () =>
        page
          .getByRole('button', { name: /Generate|Regenerate insights/ })
          .or(page.getByText('No structured content found'))
          .count(),
      { timeout: 120_000 },
    )
    .toBeGreaterThan(0);

  // Enable sharing and capture the share link.
  await page.getByTitle('Share this workspace').click();
  await page.getByRole('switch', { name: 'Toggle sharing' }).click();
  const shareUrl = page.getByLabel('Share link');
  await expect(shareUrl).toHaveValue(/\/share\/.+/, { timeout: 30_000 });
  const url = (await shareUrl.inputValue()).trim();
  await page.keyboard.press('Escape');

  // Account mode gates viewing itself: an anonymous visitor gets the sign-in
  // screen, never the workspace contents.
  const anon = await browser.newContext();
  const anonPage = await anon.newPage();
  await anonPage.goto(url);
  await expect(anonPage.getByRole('heading', { name: 'Sign in to view' })).toBeVisible({
    timeout: 30_000,
  });
  await anon.close();

  // A signed-in owner opening their own link belongs in their workspace, so
  // the share route redirects there instead of rendering a visitor copy.
  const guest = await browser.newContext();
  seedToursDone(guest);
  const guestPage = await guest.newPage();
  await signIn(guestPage, email, password);
  await guestPage.goto(url);
  await guestPage.waitForURL('**/workspace/**', { timeout: 60_000 });
  await expect(
    guestPage.locator('[data-tour="workspace-title"]').getByText('Completed', { exact: true }),
  ).toBeVisible({ timeout: 30_000 });
  await guest.close();

  await context.close();
});
