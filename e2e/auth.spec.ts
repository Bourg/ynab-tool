import type { Page } from '@playwright/test';

import {
  expect,
  fillAuthForm,
  logIn,
  newCredentials,
  signUp,
  test,
} from './fixtures';
import { APP_URL } from './support/env';

const SESSION_COOKIE = 'ynab-tool-session';

/** Turns off the browser's own form validation so the server's messages show. */
async function skipBrowserValidation(page: Page) {
  await page.locator('form').evaluate((form: HTMLFormElement) => {
    form.noValidate = true;
  });
}

test.describe('signup', () => {
  for (const [label, username, password, message] of [
    [
      'short username',
      'ab',
      'long-enough',
      'Username must be at least 3 characters',
    ],
    [
      'username with spaces',
      'has space',
      'long-enough',
      'Username may only contain letters, digits, ".", "_" and "-"',
    ],
    [
      'short password',
      'valid_name',
      'short',
      'Password must be at least 8 characters',
    ],
  ]) {
    test(`shows the server's message for a ${label}`, async ({ page }) => {
      await page.goto('/signup');
      await skipBrowserValidation(page);
      await fillAuthForm(page, { username, password }, 'Sign up');
      await expect(page.getByRole('alert')).toHaveText(message);
      await expect(page).toHaveURL(/\/signup$/);
    });
  }

  test('rejects a username that is taken', async ({ browser, user }) => {
    const other = await browser.newContext();
    const page = await other.newPage();
    await page.goto('/signup');
    await fillAuthForm(
      page,
      { username: user.username, password: 'another-password' },
      'Sign up',
    );
    await expect(page.getByRole('alert')).toHaveText('That username is taken');
    await other.close();
  });

  test('rejects a wrong signup code, even for a username that is taken', async ({
    browser,
    db,
    user,
  }) => {
    const other = await browser.newContext();
    const page = await other.newPage();
    const newcomer = newCredentials();

    for (const credentials of [newcomer, user]) {
      await page.goto('/signup');
      await fillAuthForm(page, credentials, 'Sign up', 'wrong-signup-code');
      await expect(page.getByRole('alert')).toHaveText('Incorrect signup code');
    }

    const { rowCount } = await db.query(
      'SELECT 1 FROM "User" WHERE username = $1',
      [newcomer.username],
    );
    expect(rowCount).toBe(0);
    await other.close();
  });

  test('requires a signup code', async ({ page }) => {
    await page.goto('/signup');
    await skipBrowserValidation(page);
    await fillAuthForm(page, newCredentials(), 'Sign up', '');
    await expect(page.getByRole('alert')).toHaveText('Enter your signup code');
  });

  test('stores the password as an Argon2id hash', async ({ db, user }) => {
    const { rows } = await db.query<{ passwordHash: string }>(
      'SELECT "passwordHash" FROM "User" WHERE username = $1',
      [user.username],
    );
    expect(rows[0]?.passwordHash).toMatch(/^\$argon2id\$v=19\$/);
    expect(rows[0]?.passwordHash).not.toContain(user.password);
  });

  test('sets a hardened session cookie', async ({ context, user }) => {
    void user;
    const cookie = (await context.cookies(APP_URL)).find(
      (c) => c.name === SESSION_COOKIE,
    );
    expect(cookie).toMatchObject({
      httpOnly: true,
      secure: true,
      sameSite: 'Lax',
      path: '/',
    });
    expect(cookie?.value).toMatch(/^Fe26\.2\*/);
  });
});

test.describe('login', () => {
  test('gives the same message for a wrong password and an unknown user', async ({
    browser,
    user,
  }) => {
    const other = await browser.newContext();
    const page = await other.newPage();

    await page.goto('/login');
    await fillAuthForm(page, { ...user, password: 'wrong-password' }, 'Log in');
    await expect(page.getByRole('alert')).toHaveText(
      'Incorrect username or password',
    );

    await page.reload();
    await fillAuthForm(page, newCredentials(), 'Log in');
    await expect(page.getByRole('alert')).toHaveText(
      'Incorrect username or password',
    );
    await other.close();
  });

  test('logs in with the right password', async ({ page, connected }) => {
    await page.context().clearCookies({ name: SESSION_COOKIE });
    await logIn(page, connected);
    await expect(
      page.getByRole('button', { name: 'Refresh plans' }),
    ).toBeVisible();
  });
});

test.describe('sessions', () => {
  test('logging out protects the app again', async ({ page, connected }) => {
    void connected;
    await page.getByRole('button', { name: 'Log out' }).click();
    await expect(page).toHaveURL(/\/login$/);

    await page.goto('/');
    await expect(page).toHaveURL(/\/login$/);
  });

  test('pages redirect to login when not logged in', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveURL(/\/login$/);
  });

  test('a tampered session cookie counts as logged out', async ({
    page,
    context,
    connected,
  }) => {
    void connected;
    const cookie = (await context.cookies(APP_URL)).find(
      (c) => c.name === SESSION_COOKIE,
    );
    expect(cookie).toBeDefined();
    await context.addCookies([
      { ...cookie!, value: `${cookie!.value.slice(0, -4)}AAAA` },
    ]);

    await page.goto('/');
    await expect(page).toHaveURL(/\/login$/);
  });

  test('revoking sessions logs out existing cookies', async ({
    page,
    db,
    connected,
  }) => {
    await db.query(
      'UPDATE "User" SET "sessionVersion" = "sessionVersion" + 1 WHERE username = $1',
      [connected.username],
    );

    await page.goto('/');
    await expect(page).toHaveURL(/\/login$/);

    // A fresh login works again
    await logIn(page, connected);
    await expect(
      page.getByRole('button', { name: 'Refresh plans' }),
    ).toBeVisible();
  });

  test('signing up leads to connecting YNAB', async ({ page, ynab }) => {
    void ynab;
    await signUp(page, newCredentials());
    await expect(
      page.getByRole('button', { name: 'Refresh plans' }),
    ).toBeVisible();
  });
});
