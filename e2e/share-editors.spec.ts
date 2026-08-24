import { resolve } from 'node:path';

import { expect, test } from '@playwright/test';

import { defaultFixture, seedToursDone, signIn, transcribeFixture } from './helpers';

/**
 * Share-link editors (account mode): the owner manages the editor list in the
 * share modal, a listed account gets transcript-edit rights on the shared
 * view, and removing them drops back to read-only. Real Supabase auth plus a
 * real transcription, so it only runs when configured:
 *
 *   E2E_EMAIL / E2E_PASSWORD     owner account (confirmed, trial credits)
 *   E2E_EDITOR_EMAIL             second confirmed account (E2E_PASSWORD reused)
 *
 * Without those env vars the test skips.
 */
test('share editors: grant and revoke transcript edit access', async ({ browser }) => {
  const email = process.env.E2E_EMAIL ?? '';
  const password = process.env.E2E_PASSWORD ?? '';
  const editorEmail = (process.env.E2E_EDITOR_EMAIL ?? '').toLowerCase();
  test.skip(
    !email || !password || !editorEmail,
    'set E2E_EMAIL/E2E_PASSWORD/E2E_EDITOR_EMAIL to run the editors flow',
  );
  test.setTimeout(5 * 60_000);

  const fixture = process.env.E2E_AUDIO_FIXTURE
    ? resolve(process.env.E2E_AUDIO_FIXTURE)
    : defaultFixture();

  // Owner: upload, transcribe, then manage editors on the share modal.
  const ownerContext = await browser.newContext();
  seedToursDone(ownerContext);
  const page = await ownerContext.newPage();

  await signIn(page, email, password);
  await transcribeFixture(page, fixture);

  await page.getByTitle('Share this workspace').click();
  await page.getByRole('switch', { name: 'Toggle sharing' }).click();
  const shareUrl = page.getByLabel('Share link');
  await expect(shareUrl).toHaveValue(/\/share\/.+/, { timeout: 30_000 });
  const url = (await shareUrl.inputValue()).trim();

  // Client-side validation fires before any request.
  const editorInput = page.locator('#share-editor-email');
  const addButton = page.getByRole('button', { name: 'Add', exact: true });
  await editorInput.fill('not-an-email');
  await addButton.click();
  await expect(page.getByText('Enter a valid email address.')).toBeVisible();

  // The chips render optimistically, so wait for the save round-trip to settle
  // cleanly before trusting the list.
  const editorsSaved = async () => {
    await expect(addButton).toBeEnabled({ timeout: 30_000 });
    await expect(page.getByRole('alert')).toHaveCount(0);
  };

  await editorInput.fill(editorEmail);
  await addButton.click();
  const chips = page.getByRole('list', { name: 'Current editors' });
  await expect(chips.getByText(editorEmail)).toBeVisible({ timeout: 30_000 });
  await editorsSaved();

  // A duplicate is refused instead of silently saved twice.
  await editorInput.fill(editorEmail);
  await addButton.click();
  await expect(page.getByText('That person is already on the list.')).toBeVisible();
  await page.keyboard.press('Escape');
  // Wait for the Sheet modal to fully close (backdrop removed) before proceeding
  await expect(page.locator('[role="dialog"]')).toBeHidden({ timeout: 10_000 });

  // The listed editor sees the transcript-correction banner on the share view.
  const editorContext = await browser.newContext();
  seedToursDone(editorContext);
  const editorPage = await editorContext.newPage();
  await signIn(editorPage, editorEmail, password);
  await editorPage.goto(url);
  await expect(
    editorPage.getByText('You can correct this transcript', { exact: true }),
  ).toBeVisible({ timeout: 60_000 });

  // Revoking the editor flips their view to read-only on the next load.
  await page.getByTitle('Share this workspace').click();
  await chips.getByRole('button', { name: `Remove editor ${editorEmail}` }).click();
  await expect(chips.getByText(editorEmail)).toHaveCount(0, { timeout: 30_000 });
  await editorsSaved();
  await page.keyboard.press('Escape');

  await editorPage.reload();
  await expect(editorPage.getByText('Read-only', { exact: true })).toBeVisible({
    timeout: 60_000,
  });
  await expect(
    editorPage.getByText('Ask the workspace owner to add you as an editor.'),
  ).toBeVisible();

  await editorContext.close();
  await ownerContext.close();
});
