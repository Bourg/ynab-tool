import type { Locator, Page } from '@playwright/test';

import { expect, test } from './fixtures';
import { putStandardPlan } from './support/plans';

const heldIn = (page: Page, category: string) =>
  page.getByLabel(`Account for ${category}`);

const selectedOption = (select: Locator) => select.locator('option:checked');

const nextCategory = (page: Page) =>
  page.locator('p').filter({ hasText: 'Next category to assign:' });

const balanceTable = (page: Page) =>
  page.getByRole('table').filter({ hasText: 'Minimum Working Balance' });

test.beforeEach(async ({ ynab, openPlan }) => {
  const { plan } = await putStandardPlan(ynab);
  await openPlan(plan);
});

test('offers categories one at a time, in YNAB order', async ({ page }) => {
  const next = nextCategory(page);
  await expect(next).toHaveText('Next category to assign: Rent');

  await page.getByRole('button', { name: 'Checking', exact: true }).click();
  await expect(next).toHaveText('Next category to assign: Groceries');
  await expect(selectedOption(heldIn(page, 'Rent'))).toHaveText('Checking');

  await page.getByRole('button', { name: 'Any account' }).click();
  await expect(next).toHaveText('Next category to assign: Fun Money');
  await expect(selectedOption(heldIn(page, 'Groceries'))).toHaveText(
    'Any account',
  );
});

test('only offers checking and savings accounts', async ({ page }) => {
  await expect(page.getByRole('button', { name: 'Card' })).toHaveCount(0);
  const options = heldIn(page, 'Rent').locator('option');
  await expect(options).toHaveText([
    'Unassigned',
    'Checking',
    'Savings',
    'Any account',
  ]);
});

test('lists every assignable category, without hidden or internal ones', async ({
  page,
}) => {
  await expect(page.getByText('0 of 3 categories assigned.')).toBeVisible();
  for (const name of ['Rent', 'Groceries', 'Fun Money']) {
    await expect(heldIn(page, name)).toBeVisible();
  }
  await expect(page.getByText('Old Hobby')).toHaveCount(0);
  await expect(page.getByText('Inflow: Ready to Assign')).toHaveCount(0);
});

test('changing an assignment in the table is saved', async ({ page }) => {
  await heldIn(page, 'Groceries').selectOption({ label: 'Savings' });
  await expect(page.getByText('1 of 3 categories assigned.')).toBeVisible();

  await page.reload();
  await expect(selectedOption(heldIn(page, 'Groceries'))).toHaveText('Savings');

  await heldIn(page, 'Groceries').selectOption({ label: 'Checking' });
  await page.reload();
  await expect(selectedOption(heldIn(page, 'Groceries'))).toHaveText(
    'Checking',
  );
});

test('removing an assignment puts the category back in line', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Checking', exact: true }).click();
  await expect(page.getByText('1 of 3 categories assigned.')).toBeVisible();

  const rentRow = page.getByRole('row').filter({ has: heldIn(page, 'Rent') });
  await rentRow.getByRole('button', { name: 'Remove' }).click();

  await expect(page.getByText('0 of 3 categories assigned.')).toBeVisible();
  await expect(selectedOption(heldIn(page, 'Rent'))).toHaveText('Unassigned');
  await expect(rentRow.getByRole('button', { name: 'Remove' })).toHaveCount(0);
  await expect(nextCategory(page)).toHaveText('Next category to assign: Rent');
});

test('can show only unassigned categories', async ({ page }) => {
  await heldIn(page, 'Rent').selectOption({ label: 'Checking' });
  await expect(page.getByText('1 of 3 categories assigned.')).toBeVisible();

  await page.getByLabel('Show unassigned only').check();
  await expect(heldIn(page, 'Rent')).toHaveCount(0);
  await expect(heldIn(page, 'Groceries')).toBeVisible();

  await page.getByLabel('Show unassigned only').uncheck();
  await expect(heldIn(page, 'Rent')).toBeVisible();
});

test('shows balances once every category is assigned', async ({ page }) => {
  await heldIn(page, 'Rent').selectOption({ label: 'Checking' });
  await heldIn(page, 'Groceries').selectOption({ label: 'Checking' });
  await expect(balanceTable(page)).toHaveCount(0);

  await heldIn(page, 'Fun Money').selectOption({ label: 'Any account' });
  const table = balanceTable(page);
  await expect(table).toBeVisible();

  // Checking holds Rent + Groceries; hidden and internal categories don't count
  await expect(
    table.getByRole('row').filter({ hasText: 'Checking' }),
  ).toHaveText(/Checking\s*\$5,000\.00\s*\$1,600\.00\s*Surplus of \$3,400\.00/);
  await expect(
    table.getByRole('row').filter({ hasText: 'Savings' }),
  ).toHaveText(/Savings\s*\$10,000\.00\s*\$0\.00\s*Surplus of \$10,000\.00/);
  await expect(table.getByText('Card')).toHaveCount(0);
});

test('handles balances too large for a 32-bit integer', async ({
  page,
  ynab,
  openPlan,
}) => {
  const plan = await ynab.putPlan({
    name: 'Large',
    accounts: [{ name: 'Checking', balance: 5_000_000 }],
    // $3,000,000,000.12 in milliunits
    categories: [{ name: 'Big Goal', balance: 3_000_000_000_120 }],
  });
  await openPlan(plan);

  const row = page.getByRole('row').filter({ has: heldIn(page, 'Big Goal') });
  await expect(row).toContainText('$3,000,000,000.12');

  await page.getByRole('button', { name: 'Checking', exact: true }).click();
  await expect(
    balanceTable(page).getByRole('row').filter({ hasText: 'Checking' }),
  ).toContainText('Deficit of $2,999,995,000.12');
});
