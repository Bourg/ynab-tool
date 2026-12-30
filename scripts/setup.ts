/**
 * Interactive setup: writes the project's .env file.
 *
 *   npm run setup
 *   npm run setup -- --client-id abc --client-secret xyz --force
 *
 * Every value can be passed as a flag; anything missing is prompted for
 * (or takes its default when stdin is not a terminal).
 */
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { copyFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { emitKeypressEvents } from 'node:readline';
import { createInterface } from 'node:readline/promises';
import { parseArgs, styleText } from 'node:util';

const DEFAULTS = {
  databaseUrl:
    'postgresql://postgres:development-only-postgres-password@localhost:5432/postgres',
  authorizeUri: 'https://app.ynab.com/oauth/authorize',
  tokenUri: 'https://app.ynab.com/oauth/token',
  appOrigin: 'http://localhost:3000',
} as const;

const DEVELOPER_SETTINGS_URL = 'https://app.ynab.com/settings/developer';

// ─── Styling ────────────────────────────────────────────────────────────────

// styleText drops colors when stdout isn't a TTY or NO_COLOR is set.
type Style = Parameters<typeof styleText>[0];
const paint = (style: Style, text: string) => styleText(style, text);

const bold = (s: string) => paint('bold', s);
const dim = (s: string) => paint('dim', s);
const cyan = (s: string) => paint('cyan', s);
const green = (s: string) => paint('green', s);
const yellow = (s: string) => paint('yellow', s);
const red = (s: string) => paint('red', s);
const magenta = (s: string) => paint('magenta', s);

const ok = (msg: string) => console.log(`  ${green('✔')} ${msg}`);
const warn = (msg: string) => console.log(`  ${yellow('!')} ${msg}`);
const fail = (msg: string) => console.error(`  ${red('✖')} ${msg}`);

function banner() {
  const title = 'YNAB Tool · Environment Setup';
  const width = title.length + 6;
  console.log();
  console.log(magenta(`  ╭${'─'.repeat(width)}╮`));
  console.log(magenta('  │') + `   ${bold(title)}   ` + magenta('│'));
  console.log(magenta(`  ╰${'─'.repeat(width)}╯`));
  console.log();
}

function section(step: number, total: number, title: string) {
  console.log();
  console.log(`  ${cyan(`[${step}/${total}]`)} ${bold(title)}`);
  console.log(dim(`  ${'─'.repeat(52)}`));
}

function mask(secret: string) {
  if (secret.length <= 8) return '•'.repeat(secret.length);
  return `${secret.slice(0, 4)}${'•'.repeat(8)}${secret.slice(-4)}`;
}

// ─── Prompts ────────────────────────────────────────────────────────────────

const interactive = Boolean(process.stdin.isTTY);

type Validator = (value: string) => string | null;

const required: Validator = (v) => (v ? null : 'A value is required.');

const url: Validator = (v) => {
  try {
    const parsed = new URL(v);
    return parsed.protocol ? null : 'Not a valid URL.';
  } catch {
    return 'Not a valid URL.';
  }
};

async function ask(
  label: string,
  {
    defaultValue,
    validate,
    hidden = false,
  }: { defaultValue?: string; validate?: Validator; hidden?: boolean } = {},
): Promise<string> {
  if (!interactive) {
    if (defaultValue != null) return defaultValue;
    throw new Error(
      `${label} is required; pass it as a flag when not running in a terminal.`,
    );
  }

  const hint = defaultValue != null ? dim(` (${defaultValue})`) : '';
  const prompt = `  ${cyan('?')} ${bold(label)}${hint} ${dim('›')} `;

  for (;;) {
    const answer = (
      hidden ? await readHidden(prompt) : await readLine(prompt)
    ).trim();
    const value = answer || defaultValue || '';
    const error = validate?.(value) ?? null;
    if (error == null) return value;
    console.log(`    ${red(error)}`);
  }
}

async function readLine(prompt: string): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await new Promise<string>((resolve, reject) => {
      rl.on('SIGINT', () => {
        process.stdout.write('\n');
        reject(new CancelledError());
      });
      rl.question(prompt).then(resolve, reject);
    });
  } finally {
    rl.close();
  }
}

/** Reads a line without echoing it, showing a dot per character instead. */
function readHidden(prompt: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const { stdin, stdout } = process;
    let value = '';

    stdout.write(prompt);
    emitKeypressEvents(stdin);
    stdin.setRawMode(true);
    stdin.resume();

    const cleanup = () => {
      stdin.off('keypress', onKey);
      stdin.setRawMode(false);
      stdin.pause();
    };

    const onKey = (
      str: string | undefined,
      key: { name?: string; ctrl?: boolean },
    ) => {
      if (key.ctrl && key.name === 'c') {
        cleanup();
        stdout.write('\n');
        reject(new CancelledError());
      } else if (key.name === 'return' || key.name === 'enter') {
        cleanup();
        stdout.write('\n');
        resolve(value);
      } else if (key.name === 'backspace') {
        if (value.length > 0) {
          value = value.slice(0, -1);
          stdout.write('\b \b');
        }
      } else if (str && !key.ctrl && str >= ' ') {
        value += str;
        stdout.write(dim('•'.repeat(str.length)));
      }
    };

    stdin.on('keypress', onKey);
  });
}

async function confirm(label: string, defaultYes: boolean): Promise<boolean> {
  if (!interactive) return defaultYes;
  const hint = dim(defaultYes ? ' (Y/n)' : ' (y/N)');
  const answer = (
    await readLine(`  ${cyan('?')} ${bold(label)}${hint} ${dim('›')} `)
  )
    .trim()
    .toLowerCase();
  return answer === '' ? defaultYes : answer.startsWith('y');
}

class CancelledError extends Error {}

// ─── .env rendering ─────────────────────────────────────────────────────────

interface EnvConfig {
  appOrigin: string;
  databaseUrl: string;
  sessionSecret: string;
  tokenEncryptionKey: string;
  signupCode: string;
  authorizeUri: string;
  tokenUri: string;
  clientId: string;
  clientSecret: string;
}

/**
 * dotenv doesn't unescape quotes, so wrap each value in a quote character it
 * doesn't contain (dotenv accepts ", ' and `).
 */
function quote(value: string) {
  if (/[\r\n]/.test(value)) {
    throw new Error('Values cannot contain line breaks.');
  }
  const q = ['"', "'", '`'].find((c) => !value.includes(c));
  if (q == null) {
    throw new Error('Values cannot contain all of the quote characters " \' `');
  }
  return `${q}${value}${q}`;
}

function renderEnv(c: EnvConfig) {
  return `# Generated by scripts/setup.ts on ${new Date().toISOString()}
# Re-run \`npm run setup\` to regenerate. See README.md for details.

# Public origin of the app; builds the YNAB OAuth redirect URI
APP_ORIGIN=${quote(c.appOrigin)}

# PostgreSQL connection string used by Prisma
DATABASE_URL=${quote(c.databaseUrl)}

# Encrypts the session cookie (changing it logs everyone out)
SESSION_SECRET=${quote(c.sessionSecret)}

# Encrypts YNAB tokens in the database (changing it disconnects YNAB)
TOKEN_ENCRYPTION_KEY=${quote(c.tokenEncryptionKey)}

# People must enter this to create an account (unset: nobody can sign up)
SIGNUP_CODE=${quote(c.signupCode)}

# YNAB OAuth endpoints
YNAB_AUTHORIZE_URI=${quote(c.authorizeUri)}
YNAB_TOKEN_URI=${quote(c.tokenUri)}

# YNAB OAuth application credentials (${DEVELOPER_SETTINGS_URL})
YNAB_CLIENT_ID=${quote(c.clientId)}
YNAB_CLIENT_SECRET=${quote(c.clientSecret)}
`;
}

/** Uses the flag's value if given (at least 32 characters), else generates one. */
function secretFromFlagOrRandom(
  flag: string,
  value: string | undefined,
  label: string,
): string {
  if (value != null) {
    if (value.length < 32) {
      throw new Error(`--${flag} must be at least 32 characters.`);
    }
    ok(`Using provided ${label} ${dim(mask(value))}`);
    return value;
  }
  const generated = randomBytes(48).toString('base64url');
  ok(`Generated a 64-character random ${label} ${dim(mask(generated))}`);
  return generated;
}

// ─── Main ───────────────────────────────────────────────────────────────────

const HELP = `
Usage: npm run setup -- [options]

Options:
  --output <path>          File to write (default: .env)
  --app-origin <url>       Public origin of the app (default: ${DEFAULTS.appOrigin})
  --database-url <url>     PostgreSQL connection string
  --session-secret <str>   Session secret (default: randomly generated)
  --token-encryption-key <str>
                           YNAB token encryption key (default: randomly generated)
  --signup-code <str>      Code required to sign up (default: randomly generated)
  --authorize-uri <url>    YNAB authorize URI (default: ${DEFAULTS.authorizeUri})
  --token-uri <url>        YNAB token URI (default: ${DEFAULTS.tokenUri})
  --client-id <id>         YNAB OAuth client ID
  --client-secret <secret> YNAB OAuth client secret
  --force                  Overwrite an existing file without asking
  -h, --help               Show this help
`;

async function main() {
  const { values: flags } = parseArgs({
    options: {
      output: { type: 'string', default: '.env' },
      'app-origin': { type: 'string' },
      'database-url': { type: 'string' },
      'session-secret': { type: 'string' },
      'token-encryption-key': { type: 'string' },
      'signup-code': { type: 'string' },
      'authorize-uri': { type: 'string' },
      'token-uri': { type: 'string' },
      'client-id': { type: 'string' },
      'client-secret': { type: 'string' },
      force: { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });

  if (flags.help) {
    console.log(HELP);
    return;
  }

  const outputPath = path.resolve(flags.output);
  const relativeOutput = path.relative(process.cwd(), outputPath);
  const outputName = relativeOutput.startsWith('..')
    ? outputPath
    : relativeOutput;
  const totalSteps = 4;

  banner();
  console.log(
    `  This writes ${bold(outputName)} with everything the app needs to start.`,
  );
  console.log(dim('  Press Enter to accept the default shown in parentheses.'));

  // Existing file
  if (existsSync(outputPath) && !flags.force) {
    console.log();
    warn(`${bold(outputName)} already exists.`);
    if (!(await confirm('Overwrite it? (a backup will be kept)', false))) {
      console.log();
      console.log(dim('  Nothing changed.'));
      console.log();
      return;
    }
  }

  // 1. App and database
  section(1, totalSteps, 'App and database');
  console.log(
    dim('  APP_ORIGIN is the address you open the app at in the browser.'),
  );
  const appOrigin = new URL(
    flags['app-origin'] ??
      (await ask('APP_ORIGIN', {
        defaultValue: DEFAULTS.appOrigin,
        validate: url,
      })),
  ).origin;
  console.log(
    dim(
      '  The default matches the Postgres from `docker compose up -d database`.',
    ),
  );
  const databaseUrl =
    flags['database-url'] ??
    (await ask('DATABASE_URL', {
      defaultValue: DEFAULTS.databaseUrl,
      validate: url,
    }));

  // 2. Secrets
  section(2, totalSteps, 'Secrets');
  const sessionSecret = secretFromFlagOrRandom(
    'session-secret',
    flags['session-secret'],
    'session secret',
  );
  const tokenEncryptionKey = secretFromFlagOrRandom(
    'token-encryption-key',
    flags['token-encryption-key'],
    'token encryption key',
  );

  const signupCode =
    flags['signup-code'] ?? randomBytes(18).toString('base64url');
  if (signupCode.length < 16) {
    throw new Error('--signup-code must be at least 16 characters.');
  }
  ok(`Signup code: ${bold(signupCode)}`);

  // 3. YNAB endpoints
  section(3, totalSteps, 'YNAB OAuth endpoints');
  console.log(dim('  These rarely need changing.'));
  const authorizeUri =
    flags['authorize-uri'] ??
    (await ask('YNAB_AUTHORIZE_URI', {
      defaultValue: DEFAULTS.authorizeUri,
      validate: url,
    }));
  const tokenUri =
    flags['token-uri'] ??
    (await ask('YNAB_TOKEN_URI', {
      defaultValue: DEFAULTS.tokenUri,
      validate: url,
    }));

  // 4. YNAB credentials
  section(4, totalSteps, 'YNAB OAuth application');
  if (flags['client-id'] == null || flags['client-secret'] == null) {
    console.log(
      `  Create an OAuth application at ${cyan(DEVELOPER_SETTINGS_URL)}`,
    );
    console.log(
      `  with the redirect URI ${bold(`${appOrigin}/ynab/redirect`)}`,
    );
    console.log(dim('  and copy its client ID and secret below.'));
  }
  const clientId =
    flags['client-id'] ?? (await ask('YNAB_CLIENT_ID', { validate: required }));
  const clientSecret =
    flags['client-secret'] ??
    (await ask('YNAB_CLIENT_SECRET', { validate: required, hidden: true }));

  // Write
  const config: EnvConfig = {
    appOrigin,
    databaseUrl,
    sessionSecret,
    tokenEncryptionKey,
    signupCode,
    authorizeUri,
    tokenUri,
    clientId,
    clientSecret,
  };

  console.log();
  let backupName: string | null = null;
  if (existsSync(outputPath)) {
    const backupPath = `${outputPath}.backup-${Date.now()}`;
    await copyFile(outputPath, backupPath);
    backupName = path.join(path.dirname(outputName), path.basename(backupPath));
  }
  await writeFile(outputPath, renderEnv(config), { mode: 0o600 });

  if (backupName) ok(`Backed up the old file to ${bold(backupName)}`);
  ok(`Wrote ${bold(outputName)}`);
  console.log();

  const rows: Array<[string, string]> = [
    ['APP_ORIGIN', appOrigin],
    ['DATABASE_URL', databaseUrl.replace(/:[^:@/]+@/, ':••••@')],
    ['SESSION_SECRET', mask(sessionSecret)],
    ['TOKEN_ENCRYPTION_KEY', mask(tokenEncryptionKey)],
    ['SIGNUP_CODE', signupCode],
    ['YNAB_AUTHORIZE_URI', authorizeUri],
    ['YNAB_TOKEN_URI', tokenUri],
    ['YNAB_CLIENT_ID', clientId],
    ['YNAB_CLIENT_SECRET', mask(clientSecret)],
  ];
  const keyWidth = Math.max(...rows.map(([k]) => k.length));
  for (const [key, value] of rows) {
    console.log(`    ${dim(key.padEnd(keyWidth))}  ${value}`);
  }

  console.log();
  console.log(`  ${bold('Next steps')}`);
  console.log(`    ${cyan('1.')} docker compose up -d database`);
  console.log(`    ${cyan('2.')} npx prisma migrate deploy`);
  console.log(`    ${cyan('3.')} npm run dev`);
  console.log();
}

main().catch((error: unknown) => {
  console.log();
  if (error instanceof CancelledError) {
    console.log(dim('  Cancelled. Nothing was written.'));
    console.log();
    process.exit(130);
  }
  fail(error instanceof Error ? error.message : String(error));
  console.log();
  process.exit(1);
});
