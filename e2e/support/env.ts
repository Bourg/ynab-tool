/**
 * Ports, URLs and test-only secrets shared by playwright.config.ts, the
 * global setup, the fake YNAB server and the fixtures. None of these are
 * real credentials.
 */

export const APP_PORT = 3100;
export const FAKE_YNAB_PORT = 3101;
export const TEST_DB_PORT = 5433;

export const APP_URL = `http://localhost:${APP_PORT}`;
export const FAKE_YNAB_URL = `http://localhost:${FAKE_YNAB_PORT}`;

const DB_PASSWORD = 'e2e-only-postgres-password'; // matches e2e/compose.yaml
export const TEST_DB_NAME = 'ynab_tool_e2e';
export const ADMIN_DATABASE_URL = `postgresql://postgres:${DB_PASSWORD}@localhost:${TEST_DB_PORT}/postgres`;
export const TEST_DATABASE_URL = `postgresql://postgres:${DB_PASSWORD}@localhost:${TEST_DB_PORT}/${TEST_DB_NAME}`;

export const FAKE_CLIENT_ID = 'e2e-client-id';
export const FAKE_CLIENT_SECRET = 'e2e-client-secret';

export const SIGNUP_CODE = 'e2e-only-signup-code';

/** Cookie (on localhost, so the fake sees it) naming the fake YNAB user. */
export const FAKE_USER_COOKIE = 'fake-ynab-user';

/**
 * The app server's whole environment. dotenv never overrides variables that
 * are already set, so a developer's .env can't leak into the tests.
 */
export const APP_ENV: Record<string, string> = {
  NODE_ENV: 'production',
  PORT: String(APP_PORT),
  APP_ORIGIN: APP_URL,
  DATABASE_URL: TEST_DATABASE_URL,
  SESSION_SECRET: 'e2e-only-session-secret-0123456789abcdef',
  TOKEN_ENCRYPTION_KEY: 'e2e-only-token-encryption-key-0123456789',
  SIGNUP_CODE,
  YNAB_AUTHORIZE_URI: `${FAKE_YNAB_URL}/oauth/authorize`,
  YNAB_TOKEN_URI: `${FAKE_YNAB_URL}/oauth/token`,
  YNAB_API_URL: `${FAKE_YNAB_URL}/v1`,
  YNAB_CLIENT_ID: FAKE_CLIENT_ID,
  YNAB_CLIENT_SECRET: FAKE_CLIENT_SECRET,
};
