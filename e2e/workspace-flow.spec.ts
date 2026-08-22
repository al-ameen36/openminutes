import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, test, type BrowserContext, type Page } from '@playwright/test';

/**
 * The one-shot onboarding tour keys its "seen" marker in localStorage as
 * `openminutes:tour:v1:<stage>:<accountKey>` (and the reorder tip similarly),
 * where the account key is the signed-in user's id — unknowable until after
 * login. Override the reads so the tour and reorder tip are considered done
 * for every account and never mount, keeping the coach-marks overlay from
 * intercepting clicks on the real UI.
 */
function seedToursDone(context: BrowserContext): void {
  void context.addInitScript(() => {
    const original = Storage.prototype.getItem;
    Storage.prototype.getItem = function getItem(key: string) {
      if (key.startsWith('openminutes:tour:v1') || key.startsWith('openminutes:reorder-tip:v1')) {
        return '1';
      }
      return original.call(this, key);
    };
  });
}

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
  seedToursDone(context);
  const page = await context.newPage();

  await signIn(page, email, password);

  // Upload the fixture and wait for the workspace to open.
  await page.setInputFiles('input[type="file"]', fixture);
  await page.getByRole('button', { name: 'Generate minutes' }).click();
  await page.waitForURL('**/workspace/**', { timeout: 60_000 });

  // Transcribing happens in-process; poll until the completed workspace renders.
  // Scope to the workspace title so a home-page job-list badge can't match.
  await expect(
    page.locator('[data-tour="workspace-title"]').getByText('Completed', { exact: true }),
  ).toBeVisible({ timeout: 240_000 });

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

async function signIn(page: Page, email: string, password: string): Promise<void> {
  await page.goto('/sign-in');
  await expect(page.locator('input[type="email"]')).toBeVisible();
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[type="password"]').fill(password);
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL('**/', { timeout: 30_000 });
}
