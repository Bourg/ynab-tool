/**
 * Test fixtures. Import `test` and `expect` from here, not @playwright/test.
 *
 * - `ynab`: this test's user in the fake YNAB; seed plans and flip failure
 *   flags through it. Its cookie is already set in the browser context.
 * - `user`: an app account signed up through the real signup form, with
 *   `page` logged in.
 * - `connected`: `user` + `ynab`, connected through the real OAuth flow,
 *   with `page` on the plan list.
 * - `openPlan`: opens a plan from the connected user's plan list, first making
 *   the app re-fetch that list (so plans added to the fake after connecting
 *   show up).
 * - `db`: the test database, for checks the UI can't show.
 *
 * Every test gets its own app user, fake YNAB user and plan IDs, so tests run
 * in parallel against one server and one database without cleanup.
 */
import { randomBytes } from 'node:crypto';

import { test as base, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import pg from 'pg';

import { FakeYnabUser } from './fake-ynab/client';
import type { FakePlan } from './fake-ynab/types';
import {
  APP_URL,
  FAKE_USER_COOKIE,
  SIGNUP_CODE,
  TEST_DATABASE_URL,
} from './support/env';
import { markPlanListStale, openPlanFromList } from './support/plans';

export interface Credentials {
  username: string;
  password: string;
}

export function newCredentials(): Credentials {
  return {
    username: `e2e_${randomBytes(6).toString('hex')}`,
    password: `pw-${randomBytes(6).toString('hex')}`,
  };
}

export async function fillAuthForm(
  page: Page,
  credentials: Credentials,
  button: 'Sign up' | 'Log in',
  signupCode: string = SIGNUP_CODE,
) {
  await page.getByLabel('Username').fill(credentials.username);
  await page.getByLabel('Password').fill(credentials.password);
  if (button === 'Sign up') {
    await page.getByLabel('Signup code').fill(signupCode);
  }
  await page.getByRole('button', { name: button }).click();
}

export async function signUp(page: Page, credentials: Credentials) {
  await page.goto('/signup');
  await fillAuthForm(page, credentials, 'Sign up');
  // Signup sends the browser on through /ynab/connect to YNAB's authorize
  // page and, if the fake grants access, back to the plan list. The client
  // router shows /ynab/connect in the address bar before that full-page
  // redirect starts, so wait for wherever the chain really ends.
  await page.waitForURL(
    (url) => url.pathname !== '/signup' && url.pathname !== '/ynab/connect',
  );
}

export async function logIn(page: Page, credentials: Credentials) {
  await page.goto('/login');
  await fillAuthForm(page, credentials, 'Log in');
  await page.waitForURL((url) => url.pathname !== '/login');
}

/**
 * Runs the real OAuth flow against the fake YNAB and waits for the plan list.
 * Skips the flow if the page is already on the plan list (signing up with a
 * fake YNAB user's cookie set connects straight away).
 */
export async function connectYnab(page: Page) {
  if (page.url() !== `${APP_URL}/`) {
    await page.goto('/ynab/connect');
    await page.waitForURL(`${APP_URL}/`);
  }
  await expect(
    page.getByRole('button', { name: 'Refresh plans' }),
  ).toBeVisible();
}

interface Fixtures {
  db: pg.Client;
  ynab: FakeYnabUser;
  user: Credentials;
  connected: Credentials;
  openPlan: (plan: Pick<FakePlan, 'id' | 'name'>) => Promise<void>;
}

export const test = base.extend<Fixtures>({
  // eslint-disable-next-line no-empty-pattern -- Playwright requires the destructuring
  db: async ({}, use) => {
    const client = new pg.Client({ connectionString: TEST_DATABASE_URL });
    await client.connect();
    await use(client);
    await client.end();
  },

  ynab: async ({ context }, use) => {
    const ynab = await FakeYnabUser.create();
    await context.addCookies([
      { name: FAKE_USER_COOKIE, value: ynab.key, url: APP_URL },
    ]);
    await use(ynab);
  },

  user: async ({ page }, use) => {
    const credentials = newCredentials();
    await signUp(page, credentials);
    await use(credentials);
  },

  connected: async ({ page, ynab, user }, use) => {
    void ynab; // its cookie must be set before connecting
    await connectYnab(page);
    await use(user);
  },

  openPlan: async ({ page, db, connected }, use) => {
    await use(async (plan) => {
      await markPlanListStale(db, connected.username);
      await openPlanFromList(page, plan);
    });
  },
});

export { expect };
