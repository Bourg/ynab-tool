import type pg from 'pg';

import { expect, newCredentials, signUp, test } from './fixtures';
import { APP_URL, FAKE_YNAB_URL } from './support/env';

async function integrationOf(db: pg.Client, username: string) {
  const { rows } = await db.query<{
    accessToken: string;
    refreshToken: string;
    expiresAt: Date;
  }>(
    `SELECT i."accessToken", i."refreshToken", i."expiresAt"
       FROM "YnabIntegration" i JOIN "User" u ON u.id = i."userId"
      WHERE u.username = $1`,
    [username],
  );
  return rows[0];
}

/** Makes the stored access token due for a refresh on the next request. */
async function expireAccessToken(db: pg.Client, username: string) {
  await db.query(
    `UPDATE "YnabIntegration" SET "expiresAt" = now()
      WHERE "userId" = (SELECT id FROM "User" WHERE username = $1)`,
    [username],
  );
}

test('connects through YNAB with PKCE and the configured redirect URI', async ({
  page,
  ynab,
}) => {
  const authorize = page.waitForRequest((r) =>
    r.url().startsWith(`${FAKE_YNAB_URL}/oauth/authorize`),
  );
  await signUp(page, newCredentials());
  const params = new URL((await authorize).url()).searchParams;

  expect(params.get('redirect_uri')).toBe(`${APP_URL}/ynab/redirect`);
  expect(params.get('code_challenge_method')).toBe('S256');
  expect(params.get('code_challenge')).toMatch(/^[\w-]{43}$/);
  expect(params.get('state')).toBeTruthy();

  await expect(page).toHaveURL(`${APP_URL}/`);
  await expect(
    page.getByRole('button', { name: 'Refresh plans' }),
  ).toBeVisible();
  // The fake only accepts the code with the matching code_verifier
  expect(await ynab.grants()).toEqual([
    { grantType: 'authorization_code', ok: true },
  ]);
});

test('shows a failure page when access is denied, and can try again', async ({
  page,
  ynab,
}) => {
  await ynab.setFlags({ denyNext: true });
  await signUp(page, newCredentials());

  await expect(
    page.getByRole('heading', { name: "Couldn't connect to YNAB" }),
  ).toBeVisible();
  await expect(page.getByText('YNAB access was not granted.')).toBeVisible();

  await page.getByRole('link', { name: 'Try again' }).click();
  await expect(
    page.getByRole('button', { name: 'Refresh plans' }),
  ).toBeVisible();
});

test('rejects a callback whose state was not issued to this browser', async ({
  page,
  connected,
}) => {
  void connected;
  await page.goto('/ynab/redirect?code=stolen-code&state=forged-state');
  await expect(
    page.getByText(
      'This YNAB connection attempt expired or was not started from this browser.',
    ),
  ).toBeVisible();
});

test('stores YNAB tokens encrypted', async ({ db, connected }) => {
  const integration = await integrationOf(db, connected.username);
  expect(integration?.accessToken).toMatch(/^Fe26\.2\*/);
  expect(integration?.refreshToken).toMatch(/^Fe26\.2\*/);
});

test('refreshes an expired access token', async ({
  page,
  db,
  ynab,
  connected,
}) => {
  const before = await integrationOf(db, connected.username);
  await expireAccessToken(db, connected.username);

  await page.reload();
  await expect(
    page.getByRole('button', { name: 'Refresh plans' }),
  ).toBeVisible();

  const grants = await ynab.grants();
  expect(grants.at(-1)).toEqual({ grantType: 'refresh_token', ok: true });
  const after = await integrationOf(db, connected.username);
  expect(after?.refreshToken).not.toBe(before?.refreshToken);
  expect(after?.expiresAt.getTime()).toBeGreaterThan(Date.now() + 60_000);
});

test('concurrent requests rotate the refresh token only once', async ({
  page,
  context,
  db,
  ynab,
  connected,
}) => {
  void page;
  await expireAccessToken(db, connected.username);
  const grantsBefore = (await ynab.grants()).length;

  const pages = await Promise.all([context.newPage(), context.newPage()]);
  await Promise.all(pages.map((p) => p.goto('/')));
  for (const p of pages) {
    await expect(
      p.getByRole('button', { name: 'Refresh plans' }),
    ).toBeVisible();
  }

  const refreshes = (await ynab.grants())
    .slice(grantsBefore)
    .filter((g) => g.grantType === 'refresh_token' && g.ok);
  expect(refreshes).toHaveLength(1);
});

test('sends the user to reconnect when YNAB revokes access', async ({
  page,
  db,
  ynab,
  connected,
}) => {
  await ynab.revokeTokens();
  await expireAccessToken(db, connected.username);
  const grantsBefore = (await ynab.grants()).length;

  // The refresh fails, the integration is dropped, and the user goes through
  // YNAB's authorization again (which the fake grants straight away).
  await page.reload();
  await expect(
    page.getByRole('button', { name: 'Refresh plans' }),
  ).toBeVisible();

  expect((await ynab.grants()).slice(grantsBefore)).toEqual([
    { grantType: 'refresh_token', ok: false, error: 'invalid_grant' },
    { grantType: 'authorization_code', ok: true },
  ]);
});
