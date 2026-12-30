/**
 * A screenshot of every surface at desktop and phone size, for reviewing
 * visual work. Not part of the normal run: `npm run test:screenshots` writes
 * them to test-results/screenshots/. Nothing here asserts on pixels.
 */
import path from 'node:path';

import type { Page, TestInfo } from '@playwright/test';

import type { FakeYnabUser } from './fake-ynab/client';
import { expect, test } from './fixtures';

const VIEWPORTS = {
  desktop: { width: 1280, height: 800 },
  phone: { width: 390, height: 844 },
};

/** A realistic household plan, so the review shows real-looking content. */
async function putHousehold(ynab: FakeYnabUser) {
  return await ynab.putPlan({
    name: 'Household',
    accounts: [
      { name: 'Joint checking', type: 'checking', balance: 4_812_370 },
      { name: 'High-yield savings', type: 'savings', balance: 18_250_000 },
      { name: 'Bills checking', type: 'checking', balance: 1_096_450 },
      { name: 'Visa', type: 'creditCard', balance: -612_880 },
    ],
    categories: [
      { name: 'Rent', balance: 2_150_000 },
      { name: 'Electric', balance: 96_400 },
      { name: 'Internet', balance: 65_000 },
      { name: 'Groceries', balance: 512_270 },
      { name: 'Car insurance', balance: 734_000 },
      { name: 'Emergency fund', balance: 12_000_000 },
      { name: 'Vacation', balance: 1_840_000 },
      { name: 'Gifts', balance: 215_500 },
      { name: 'Dining out', balance: 88_150 },
      { name: 'Old gym', balance: 0, hidden: true },
      {
        name: 'Inflow: Ready to Assign',
        balance: 310_000,
        internal: true,
        groupName: 'Internal Master Category',
      },
    ],
  });
}

for (const [size, viewport] of Object.entries(VIEWPORTS)) {
  test.describe(`${size} @screenshot`, () => {
    test.use({ viewport });

    const shot = async (page: Page, info: TestInfo, name: string) => {
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({
        path: path.join(
          info.project.outputDir,
          'screenshots',
          `${name}-${size}.png`,
        ),
        fullPage: true,
      });
    };

    test('auth and error pages', async ({ page }, info) => {
      await page.goto('/login');
      await shot(page, info, 'login');

      await page.goto('/signup');
      await page.locator('form').evaluate((f: HTMLFormElement) => {
        f.noValidate = true;
      });
      await page.getByLabel('Username').fill('al');
      await page.getByLabel('Password').fill('correct-horse');
      await page.getByRole('button', { name: 'Sign up' }).click();
      await expect(page.getByRole('alert')).toBeVisible();
      await shot(page, info, 'signup-error');

      await page.goto('/no-such-page');
      await shot(page, info, 'not-found');
    });

    test('connected pages', async ({
      page,
      db,
      ynab,
      connected,
      openPlan,
    }, info) => {
      await page.goto('/ynab/redirect?code=x&state=forged');
      await shot(page, info, 'connect-failed');

      const plan = await putHousehold(ynab);
      await ynab.putPlan({ name: 'Side business' });
      await openPlan(plan);
      await shot(page, info, 'plan-start');

      // File a few, so slots show counts
      for (const account of [
        'Bills checking',
        'Bills checking',
        'Bills checking',
      ]) {
        await page.getByRole('button', { name: account }).click();
        await expect(page.getByRole('button', { name: account })).toBeEnabled();
      }
      await shot(page, info, 'plan-sorting');

      for (const account of [
        'Joint checking',
        'High-yield savings',
        'High-yield savings',
        'Any account',
        'Joint checking',
        'Joint checking',
      ]) {
        await page.getByRole('button', { name: account }).click();
        await expect(
          page.getByRole('button', { name: 'Reload plan' }),
        ).toBeEnabled();
      }
      await shot(page, info, 'plan-done');

      await page.goto('/');
      await shot(page, info, 'plan-list');

      // Refreshing is ignored within 30 s of the last one: move that back
      await db.query(
        `UPDATE "YnabIntegration" SET "plansSyncedAt" = now() - interval '1 hour'
          WHERE "userId" = (SELECT id FROM "User" WHERE username = $1)`,
        [connected.username],
      );
      await ynab.setFlags({ rateLimited: true });
      await page.getByRole('button', { name: 'Refresh plans' }).click();
      await expect(page.getByRole('alert')).toBeVisible();
      await shot(page, info, 'plan-list-error');
    });
  });
}
