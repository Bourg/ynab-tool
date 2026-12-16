import { FakeYnabUser } from './fake-ynab/client';
import { connectYnab, expect, newCredentials, signUp, test } from './fixtures';
import { APP_URL, FAKE_USER_COOKIE } from './support/env';
import {
  markPlanListStale,
  openPlanFromList,
  putStandardPlan,
} from './support/plans';
import {
  captureServerFnCall,
  encodeServerFnData,
  replayServerFnCall,
} from './support/serverFn';

const GENERIC_ERROR = 'Something went wrong. Please try again.';

test.beforeEach(async ({ ynab, openPlan }) => {
  const { plan } = await putStandardPlan(ynab);
  await openPlan(plan);
});

/** Assigns Rent from the table and returns that server function call. */
async function captureAssignCall(page: import('@playwright/test').Page) {
  return await captureServerFnCall(page, () =>
    page.getByLabel('Account for Rent').selectOption({ label: 'Checking' }),
  );
}

test('rejects server function calls from other sites', async ({ page }) => {
  const call = await captureAssignCall(page);

  const sameSite = await replayServerFnCall(page, call);
  expect(sameSite.status()).toBe(200);

  const crossSite = await replayServerFnCall(page, call, {
    headers: { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' },
  });
  expect(crossSite.status()).toBe(403);
});

test('hides internal error details from the browser', async ({ page }) => {
  const call = await captureAssignCall(page);

  const response = await replayServerFnCall(page, call, {
    body: await encodeServerFnData({ categoryId: 42, assignment: 'nope' }),
  });
  const text = await response.text();
  expect(text).toContain(GENERIC_ERROR);
  expect(text).not.toMatch(/invalid_type|ZodError|Prisma|\bat .+:\d+:\d+/);
});

test("can't assign another user's category or account", async ({
  page,
  browser,
  db,
}) => {
  // Another user with their own plan
  const otherYnab = await FakeYnabUser.create();
  const other = await putStandardPlan(otherYnab, 'Not Yours');
  const otherContext = await browser.newContext();
  await otherContext.addCookies([
    { name: FAKE_USER_COOKIE, value: otherYnab.key, url: APP_URL },
  ]);
  const otherPage = await otherContext.newPage();
  await signUp(otherPage, newCredentials());
  await connectYnab(otherPage);
  await openPlanFromList(otherPage, other.plan);
  await otherContext.close();

  const call = await captureAssignCall(page);
  for (const data of [
    { categoryId: other.categoryId.Rent, assignment: 'anyAccount' },
    {
      categoryId: other.categoryId.Rent,
      assignment: { accountId: other.accountId.Checking },
    },
  ]) {
    const response = await replayServerFnCall(page, call, {
      body: await encodeServerFnData(data),
    });
    expect(await response.text()).toContain(
      'Could not assign that category. Reload and try again.',
    );
  }

  const { rows } = await db.query<{
    assignedToAccountId: string | null;
    anyAccount: boolean;
  }>(
    'SELECT "assignedToAccountId", "anyAccount" FROM "Category" WHERE id = $1',
    [other.categoryId.Rent],
  );
  expect(rows[0]).toEqual({ assignedToAccountId: null, anyAccount: false });
});

test('error pages leak no server internals', async ({
  page,
  db,
  ynab,
  connected,
}) => {
  const { plan } = await putStandardPlan(ynab, 'Rate Limited');
  // Let the app learn about the plan, then fail its first full sync
  await markPlanListStale(db, connected.username);
  await page.goto('/');
  await expect(page.getByRole('link', { name: 'Rate Limited' })).toBeVisible();
  await ynab.setFlags({ rateLimited: true });

  const response = await page.goto(`/plan/${plan.id}`);
  await expect(
    page.getByRole('heading', { name: 'Something went wrong' }),
  ).toBeVisible();
  const html = (await response?.text()) ?? '';
  expect(html).not.toMatch(
    /YnabSyncError|too_many_requests|node_modules|\.mjs:\d+/,
  );
});
