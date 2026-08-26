import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, type BrowserContext, type Page } from '@playwright/test';

/**
 * The one-shot onboarding tour keys its "seen" marker in localStorage as
 * `openminutes:tour:v1:<stage>:<accountKey>` (and the reorder tip similarly),
 * where the account key is the signed-in user's id — unknowable until after
 * login. Override the reads so the tour and reorder tip are considered done
 * for every account and never mount, keeping the coach-marks overlay from
 * intercepting clicks on the real UI.
 */
export function seedToursDone(context: BrowserContext): void {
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

export async function signIn(page: Page, email: string, password: string): Promise<void> {
  await page.goto('/sign-in');
  await expect(page.locator('input[type="email"]')).toBeVisible();
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[type="password"]').fill(password);
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL('**/', { timeout: 30_000 });
}

/** Uploads the fixture as the signed-in user and waits for transcription. */
export async function transcribeFixture(page: Page, fixture: string): Promise<void> {
  await page.goto('/record');
  await expect(page.getByText('Capture your next')).toBeVisible({ timeout: 30_000 });
  const fabToggle = page.getByRole('button', { name: /Open actions|Close actions/ });
  await expect(fabToggle).toBeVisible({ timeout: 10_000 });
  if ((await fabToggle.getAttribute('aria-expanded')) !== 'true') {
    await fabToggle.click();
  }
  const uploadBtn = page.getByRole('button', { name: 'Upload a recording' });
  await expect(uploadBtn).toBeVisible({ timeout: 10_000 });
  await uploadBtn.click();
  const fileInput = page.locator('input[type="file"]');
  await expect(fileInput).toBeAttached({ timeout: 30_000 });
  await fileInput.setInputFiles(fixture);
  await page.getByRole('button', { name: 'Generate minutes' }).click();
  await page.waitForURL('**/workspace/**', { timeout: 60_000 });
  await expect(
    page.locator('[data-tour="workspace-title"]').getByText('Completed', { exact: true }),
  ).toBeVisible({ timeout: 240_000 });
}

/** Default audio fixture: a 3s sine wave bundled with the server tests. */
export function defaultFixture(): string {
  return resolve(dirname(fileURLToPath(import.meta.url)), '..', 'src/server/fixtures/sine-3s.ogg');
}
