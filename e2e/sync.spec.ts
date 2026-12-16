import { randomUUID } from 'node:crypto';

import type { Page } from '@playwright/test';

import { expect, test } from './fixtures';
import { putStandardPlan } from './support/plans';

const heldIn = (page: Page, category: string) =>
  page.getByLabel(`Account for ${category}`);

test('the first visit loads the whole plan', async ({ ynab, openPlan }) => {
  const { plan } = await putStandardPlan(ynab);
  await openPlan(plan);

  const planRequests = (await ynab.requests()).filter(
    (r) => r.path === `/v1/plans/${plan.id}`,
  );
  expect(planRequests).toEqual([
    { path: `/v1/plans/${plan.id}`, lastKnowledgeOfServer: null },
  ]);
});

test('"Reload Plan" applies only what changed in YNAB', async ({
  page,
  ynab,
  openPlan,
}) => {
  const { plan, accountId, categoryId } = await putStandardPlan(ynab);
  await openPlan(plan);
  await heldIn(page, 'Fun Money').selectOption({ label: 'Savings' });
  await heldIn(page, 'Rent').selectOption({ label: 'Checking' });
  await expect(page.getByText('2 of 3 categories assigned.')).toBeVisible();

  await ynab.upsertCategory(plan.id, {
    id: categoryId.Groceries,
    name: 'Food',
  });
  await ynab.upsertCategory(plan.id, { id: randomUUID(), name: 'Vacation' });
  await ynab.deleteCategory(plan.id, categoryId.Rent);
  await ynab.upsertAccount(plan.id, { id: accountId.Savings, closed: true });

  await page.getByRole('button', { name: 'Reload Plan' }).click();

  await expect(heldIn(page, 'Food')).toBeVisible();
  await expect(heldIn(page, 'Groceries')).toHaveCount(0);
  await expect(heldIn(page, 'Vacation')).toBeVisible();
  await expect(heldIn(page, 'Rent')).toHaveCount(0);
  // Fun Money was held in Savings, which is now closed
  await expect(heldIn(page, 'Fun Money').locator('option:checked')).toHaveText(
    'Unassigned',
  );
  await expect(heldIn(page, 'Food').locator('option')).toHaveText([
    'Unassigned',
    'Checking',
    'Any account',
  ]);
  await expect(page.getByText('0 of 3 categories assigned.')).toBeVisible();

  const last = (await ynab.requests()).at(-1);
  expect(last?.path).toBe(`/v1/plans/${plan.id}`);
  expect(last?.lastKnowledgeOfServer).toEqual(expect.any(Number));
});

test('assignments survive a full resync', async ({
  page,
  db,
  ynab,
  openPlan,
}) => {
  const { plan } = await putStandardPlan(ynab);
  await openPlan(plan);
  await heldIn(page, 'Rent').selectOption({ label: 'Checking' });
  await expect(page.getByText('1 of 3 categories assigned.')).toBeVisible();

  // What the internal-categories migration does to every plan
  await db.query('UPDATE "Plan" SET "serverKnowledge" = NULL WHERE id = $1', [
    plan.id,
  ]);
  await page.reload();

  await expect(heldIn(page, 'Rent').locator('option:checked')).toHaveText(
    'Checking',
  );
  expect((await ynab.requests()).at(-1)).toEqual({
    path: `/v1/plans/${plan.id}`,
    lastKnowledgeOfServer: null,
  });
});
