import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import type pg from 'pg';

import type { FakeYnabUser } from '../fake-ynab/client';
import type { FakePlan } from '../fake-ynab/types';

/**
 * A small plan with one of everything the assignment flow cares about:
 * assignable accounts, an account that can't be assigned, ordinary
 * categories, and a hidden and an internal category that are never offered.
 * Balances are milliunits.
 */
export async function putStandardPlan(ynab: FakeYnabUser, name = 'Household') {
  const plan = await ynab.putPlan({
    name,
    accounts: [
      { name: 'Checking', type: 'checking', balance: 5_000_000 },
      { name: 'Savings', type: 'savings', balance: 10_000_000 },
      { name: 'Card', type: 'creditCard', balance: -250_000 },
    ],
    categories: [
      { name: 'Rent', balance: 1_200_000 },
      { name: 'Groceries', balance: 400_000 },
      { name: 'Fun Money', balance: 50_000 },
      { name: 'Old Hobby', balance: 7_000, hidden: true },
      {
        name: 'Inflow: Ready to Assign',
        balance: 99_000,
        internal: true,
        groupName: 'Internal Master Category',
      },
    ],
  });
  return { plan, ...idsByName(plan) };
}

export function idsByName(plan: FakePlan) {
  return {
    accountId: Object.fromEntries(plan.accounts.map((a) => [a.name, a.id])),
    categoryId: Object.fromEntries(plan.categories.map((c) => [c.name, c.id])),
  };
}

/**
 * Makes the app fetch the plan list from YNAB on the next visit. The app
 * caches the list for an hour, so plans a test adds to the fake after
 * connecting aren't known (or reachable) until it's refreshed.
 */
export async function markPlanListStale(db: pg.Client, username: string) {
  await db.query(
    `UPDATE "YnabIntegration" SET "plansSyncedAt" = NULL
      WHERE "userId" = (SELECT id FROM "User" WHERE username = $1)`,
    [username],
  );
}

/** Opens a plan the way a user does: from the plan list. */
export async function openPlanFromList(
  page: Page,
  plan: Pick<FakePlan, 'id' | 'name'>,
) {
  await page.goto('/');
  await page.getByRole('link', { name: plan.name, exact: true }).click();
  await expect(
    page.getByRole('heading', { level: 1, name: plan.name }),
  ).toBeVisible();
}
