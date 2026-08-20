import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, test, type Page } from '@playwright/test';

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
    : resolve(dirname(fileURLToPath(import.meta.url)), '..', 'src/server/fixtures/sine-3s.ogg');

  const context = await browser.newContext();
  const page = await context.newPage();

  await signIn(page, email, password);
  await dismissTour(page);

  // Upload the fixture and wait for the workspace to open.
  await page.setInputFiles('input[type="file"]', fixture);
  await page.getByRole('button', { name: 'Generate minutes' }).click();
  await page.waitForURL('**/workspace/**', { timeout: 60_000 });

  // Transcribing happens in-process; poll until the completed workspace renders.
  await expect(page.getByText('Completed', { exact: true })).toBeVisible({ timeout: 240_000 });
  await dismissTour(page);

  // Minutes auto-generate once the transcript lands. Either real insights or
  // the "no structured content" state proves the AI run completed.
  await expect
    .poll(
      () =>
        page
          .getByRole('button', { name: 'Regenerate insights' })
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

  // The link works from an unauthenticated context.
  const guest = await browser.newContext();
  const guestPage = await guest.newPage();
  await guestPage.goto(url);
  await expect(guestPage.getByText('Completed', { exact: true })).toBeVisible({ timeout: 30_000 });
  await guest.close();

  await context.close();
});

async function signIn(page: Page, email: string, password: string): Promise<void> {
  await page.goto('/sign-in');
  await expect(page.locator('input[type="email"]')).toBeVisible();
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[type="password"]').fill(password);
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL('**/', { timeout: 30_000 });
}

/** Dismisses the one-shot onboarding overlay so it can't block the upload UI. */
async function dismissTour(page: Page): Promise<void> {
  const tour = page.locator('[role="dialog"]').first();
  await tour.waitFor({ state: 'visible', timeout: 10_000 }).catch(() => {});
  await page.keyboard.press('Escape');
}
