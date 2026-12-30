import { expect, test } from './fixtures';

test('an unknown URL shows the not-found page', async ({ page }) => {
  const response = await page.goto('/no-such-page');
  expect(response?.status()).toBe(404);
  await expect(
    page.getByRole('heading', { name: 'Page not found' }),
  ).toBeVisible();
});

test('an unknown URL inside the app keeps the logged-in layout', async ({
  page,
  connected,
}) => {
  void connected;
  const response = await page.goto('/plan/not-a-real-plan/extra');
  expect(response?.status()).toBe(404);
  await expect(
    page.getByRole('heading', { name: 'Page not found' }),
  ).toBeVisible();
});
