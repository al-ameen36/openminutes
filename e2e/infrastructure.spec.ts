import { expect, test } from '@playwright/test';

test('health endpoint answers ok', async ({ request }) => {
  const res = await request.get('/api/health');
  expect(res.status()).toBe(200);
  expect(await res.json()).toEqual({ status: 'ok' });
});

test('security headers are present on HTML responses', async ({ request }) => {
  const res = await request.get('/');
  const headers = res.headers();
  expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
  expect(headers['x-frame-options']).toBe('DENY');
  expect(headers['strict-transport-security']).toContain('max-age=31536000');
  expect(headers['x-content-type-options']).toBe('nosniff');
  expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
});

test('security headers are present on API responses', async ({ request }) => {
  const res = await request.get('/api/health');
  const headers = res.headers();
  expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
  expect(headers['x-content-type-options']).toBe('nosniff');
});

test('unknown routes show the 404 page', async ({ page }) => {
  await page.goto('/definitely-not-a-real-route');
  await expect(page.getByText("This page doesn't exist.")).toBeVisible();
});

test('sign-in page renders', async ({ page }) => {
  await page.goto('/sign-in');
  // With auth enabled the login form renders a heading; on a legacy/no-auth
  // stack the page explains that sign-in is disabled instead. Accept either.
  await expect(
    page
      .getByRole('heading', { level: 1 })
      .or(page.getByText(/auth isn't configured on this server/i)),
  ).toBeVisible();
});
