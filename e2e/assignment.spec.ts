import type { Locator, Page } from '@playwright/test';

import { expect, test } from './fixtures';
import { putStandardPlan } from './support/plans';

const heldIn = (page: Page, category: string) =>
  page.getByLabel(`Filed in for ${category}`);

const selectedOption = (select: Locator) => select.locator('option:checked');

/** The envelope on the sorting desk: the next category's name and balance */
const nextToFile = (page: Page) => page.getByRole('status');

const balanceCheck = (page: Page) =>
  page.getByRole('list', { name: 'Balance check' });

test.beforeEach(async ({ ynab, openPlan }) => {
  const { plan } = await putStandardPlan(ynab);
  await openPlan(plan);
});

test('offers categories one at a time, in YNAB order', async ({ page }) => {
  const next = nextToFile(page);
  await expect(next).toHaveText(/^Rent\$/);

  await page.getByRole('button', { name: 'Checking', exact: true }).click();
  await expect(next).toHaveText(/^Groceries\$/);
  await expect(selectedOption(heldIn(page, 'Rent'))).toHaveText('Checking');

  await page.getByRole('button', { name: 'Any account' }).click();
  await expect(next).toHaveText(/^Fun Money\$/);
  await expect(selectedOption(heldIn(page, 'Groceries'))).toHaveText(
    'Any account',
  );
});

test('only offers checking and savings accounts', async ({ page }) => {
  await expect(page.getByRole('button', { name: 'Card' })).toHaveCount(0);
  const options = heldIn(page, 'Rent').locator('option');
  await expect(options).toHaveText([
    'Unfiled',
    'Checking',
    'Savings',
    'Any account',
  ]);
});

test('lists every fileable category, without hidden or internal ones', async ({
  page,
}) => {
  await expect(page.getByText('0 of 3 filed')).toBeVisible();
  for (const name of ['Rent', 'Groceries', 'Fun Money']) {
    await expect(heldIn(page, name)).toBeVisible();
  }
  await expect(page.getByText('Old Hobby')).toHaveCount(0);
  await expect(page.getByText('Inflow: Ready to Assign')).toHaveCount(0);
});

test('changing a filing in the table is saved', async ({ page }) => {
  await heldIn(page, 'Groceries').selectOption({ label: 'Savings' });
  await expect(page.getByText('1 of 3 filed')).toBeVisible();

  await page.reload();
  await expect(selectedOption(heldIn(page, 'Groceries'))).toHaveText('Savings');

  await heldIn(page, 'Groceries').selectOption({ label: 'Checking' });
  await page.reload();
  await expect(selectedOption(heldIn(page, 'Groceries'))).toHaveText(
    'Checking',
  );
});

test('removing a filing puts the category back in line', async ({ page }) => {
  await page.getByRole('button', { name: 'Checking', exact: true }).click();
  await expect(page.getByText('1 of 3 filed')).toBeVisible();

  const rentRow = page.getByRole('row').filter({ has: heldIn(page, 'Rent') });
  await rentRow.getByRole('button', { name: 'Remove' }).click();

  await expect(page.getByText('0 of 3 filed')).toBeVisible();
  await expect(selectedOption(heldIn(page, 'Rent'))).toHaveText('Unfiled');
  await expect(rentRow.getByRole('button', { name: 'Remove' })).toHaveCount(0);
  await expect(nextToFile(page)).toHaveText(/^Rent\$/);
});

test('can show only unfiled categories', async ({ page }) => {
  await heldIn(page, 'Rent').selectOption({ label: 'Checking' });
  await expect(page.getByText('1 of 3 filed')).toBeVisible();

  await page.getByLabel('Show unfiled only').check();
  await expect(heldIn(page, 'Rent')).toHaveCount(0);
  await expect(heldIn(page, 'Groceries')).toBeVisible();

  await page.getByLabel('Show unfiled only').uncheck();
  await expect(heldIn(page, 'Rent')).toBeVisible();
});

test('shows the balance check once every category is filed', async ({
  page,
}) => {
  await heldIn(page, 'Rent').selectOption({ label: 'Checking' });
  await heldIn(page, 'Groceries').selectOption({ label: 'Checking' });
  await expect(balanceCheck(page)).toHaveCount(0);

  await heldIn(page, 'Fun Money').selectOption({ label: 'Any account' });
  const check = balanceCheck(page);
  await expect(check).toBeVisible();

  // Checking holds Rent + Groceries; hidden and internal categories don't count
  await expect(
    check.getByRole('listitem').filter({ hasText: 'Checking' }),
  ).toHaveText(
    /^Checking\s*Holds\s*\$5,000\.00\s*Needs\s*\$1,600\.00\s*\$3,400\.00 to spare$/,
  );
  await expect(
    check.getByRole('listitem').filter({ hasText: 'Savings' }),
  ).toHaveText(
    /^Savings\s*Holds\s*\$10,000\.00\s*Needs\s*\$0\.00\s*\$10,000\.00 to spare$/,
  );
  await expect(check.getByText('Card')).toHaveCount(0);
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
    balanceCheck(page).getByRole('listitem').filter({ hasText: 'Checking' }),
  ).toContainText('$2,999,995,000.12 short');
});
