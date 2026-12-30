import type pg from 'pg';

import { FakeYnabUser } from './fake-ynab/client';
import { connectYnab, expect, newCredentials, signUp, test } from './fixtures';
import { FAKE_USER_COOKIE, APP_URL } from './support/env';
import { openPlanFromList, putStandardPlan } from './support/plans';

test('lists the plans from YNAB', async ({ page, ynab }) => {
  await ynab.putPlan({ name: 'Household' });
  await ynab.putPlan({ name: 'Side Business' });
  await signUp(page, newCredentials());
  await connectYnab(page);

  await expect(page.getByRole('link', { name: 'Household' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Side Business' })).toBeVisible();
});

/** "Refresh plans" is ignored within 30 s of the last refresh: move that back. */
async function allowPlanRefresh(db: pg.Client, username: string) {
  await db.query(
    `UPDATE "YnabIntegration" SET "plansSyncedAt" = now() - interval '1 hour'
      WHERE "userId" = (SELECT id FROM "User" WHERE username = $1)`,
    [username],
  );
}

test('"Refresh plans" picks up added and removed plans', async ({
  page,
  db,
  ynab,
  connected,
}) => {
  const kept = await ynab.putPlan({ name: 'Kept' });
  const removed = await ynab.putPlan({ name: 'Removed Later' });
  await allowPlanRefresh(db, connected.username);
  await page.getByRole('button', { name: 'Refresh plans' }).click();
  await expect(page.getByRole('link', { name: 'Removed Later' })).toBeVisible();

  await ynab.removePlan(removed.id);
  await ynab.putPlan({ name: 'Added Later' });
  await allowPlanRefresh(db, connected.username);
  await page.getByRole('button', { name: 'Refresh plans' }).click();

  await expect(page.getByRole('link', { name: 'Added Later' })).toBeVisible();
  await expect(page.getByRole('link', { name: kept.name })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Removed Later' })).toHaveCount(
    0,
  );
});

test("another user's plan is not found", async ({
  page,
  browser,
  connected,
}) => {
  void connected;
  // A second user with their own YNAB and plan
  const otherYnab = await FakeYnabUser.create();
  const { plan: otherPlan } = await putStandardPlan(otherYnab, 'Not Yours');
  const otherContext = await browser.newContext();
  await otherContext.addCookies([
    { name: FAKE_USER_COOKIE, value: otherYnab.key, url: APP_URL },
  ]);
  const otherPage = await otherContext.newPage();
  await signUp(otherPage, newCredentials());
  await connectYnab(otherPage);
  await openPlanFromList(otherPage, otherPlan);
  await otherContext.close();

  const response = await page.goto(`/plan/${otherPlan.id}`);
  expect(response?.status()).toBe(404);
  await expect(
    page.getByRole('heading', { name: 'Page not found' }),
  ).toBeVisible();
  await expect(page.getByText('Not Yours')).toHaveCount(0);
});

test('an unknown plan is not found', async ({ page, connected }) => {
  void connected;
  const response = await page.goto(
    '/plan/00000000-0000-0000-0000-000000000000',
  );
  expect(response?.status()).toBe(404);
  await expect(
    page.getByRole('heading', { name: 'Page not found' }),
  ).toBeVisible();
});

test('shows a short message when YNAB rate-limits a reload', async ({
  page,
  ynab,
  openPlan,
}) => {
  const { plan } = await putStandardPlan(ynab);
  await openPlan(plan);

  await ynab.setFlags({ rateLimited: true });
  await page.getByRole('button', { name: 'Reload plan' }).click();
  await expect(page.getByRole('alert')).toHaveText(
    'YNAB rate limit reached. Try again in a few minutes.',
  );
});
