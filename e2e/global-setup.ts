/**
 * Runs once before the suite: starts the test Postgres (e2e/compose.yaml),
 * recreates and migrates the test database, and starts the fake YNAB.
 * The function it returns runs once after the suite.
 */
import { execFileSync } from 'node:child_process';
import path from 'node:path';

import pg from 'pg';

import { startFakeYnab } from './fake-ynab/server';
import {
  ADMIN_DATABASE_URL,
  FAKE_YNAB_PORT,
  TEST_DATABASE_URL,
  TEST_DB_NAME,
} from './support/env';

const projectDir = path.resolve(import.meta.dirname, '..');

/** Runs a command quietly; its output is shown only if it fails. */
function run(command: string, args: string[], env?: NodeJS.ProcessEnv) {
  try {
    execFileSync(command, args, {
      cwd: projectDir,
      stdio: 'pipe',
      encoding: 'utf8',
      env: { ...process.env, ...env },
    });
  } catch (error) {
    const { stdout, stderr } = error as { stdout?: string; stderr?: string };
    throw new Error(
      `\`${command} ${args.join(' ')}\` failed:\n${stdout ?? ''}${stderr ?? ''}`,
      { cause: error },
    );
  }
}

async function admin(sql: string) {
  const client = new pg.Client({ connectionString: ADMIN_DATABASE_URL });
  await client.connect();
  try {
    await client.query(sql);
  } finally {
    await client.end();
  }
}

export default async function globalSetup() {
  try {
    run('docker', ['compose', '-f', 'e2e/compose.yaml', 'up', '-d', '--wait']);
  } catch (error) {
    throw new Error(
      'Could not start the test database with Docker. Is Docker running, and can your user run `docker ps` without sudo? See the cause below.',
      { cause: error },
    );
  }

  await admin(`DROP DATABASE IF EXISTS ${TEST_DB_NAME} WITH (FORCE)`);
  await admin(`CREATE DATABASE ${TEST_DB_NAME}`);
  // Also checks every migration applies cleanly from an empty database
  run(path.join('node_modules', '.bin', 'prisma'), ['migrate', 'deploy'], {
    DATABASE_URL: TEST_DATABASE_URL,
    // Takes priority in prisma.config.ts, so a developer's .env must not set it
    DATABASE_URL_UNPOOLED: TEST_DATABASE_URL,
  });

  const fakeYnab = await startFakeYnab(FAKE_YNAB_PORT);

  return async () => {
    await fakeYnab.close();
    await admin(`DROP DATABASE IF EXISTS ${TEST_DB_NAME} WITH (FORCE)`);
  };
}
