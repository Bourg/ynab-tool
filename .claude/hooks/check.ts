/**
 * Stop hook: runs `npm run check` (typecheck, lint, format check) whenever
 * the working tree has changes, and keeps Claude working until it passes.
 *
 * To avoid an endless loop, Claude may stop if a retry produces exactly the
 * same failures as the previous attempt; the user is then warned instead.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const projectDir = process.env.CLAUDE_PROJECT_DIR ?? process.cwd();

async function readStdin(): Promise<string> {
  let data = '';
  for await (const chunk of process.stdin) data += chunk;
  return data;
}

const input = JSON.parse(await readStdin()) as {
  session_id?: string;
  stop_hook_active?: boolean;
};

// Nothing changed since the last commit: nothing to check
const status = spawnSync('git', ['status', '--porcelain'], {
  cwd: projectDir,
  encoding: 'utf8',
});
if (status.status === 0 && status.stdout.trim() === '') process.exit(0);

const check = spawnSync('npm', ['run', '--silent', 'check'], {
  cwd: projectDir,
  encoding: 'utf8',
});

const stateFile = path.join(
  tmpdir(),
  `claude-ynab-tool-check-${input.session_id ?? 'unknown'}`,
);

if (check.status === 0) {
  rmSync(stateFile, { force: true });
  process.exit(0);
}

const output = `${check.stdout}${check.stderr}`.trim();
const fingerprint = createHash('sha256').update(output).digest('hex');

let previous: string | null = null;
try {
  previous = readFileSync(stateFile, 'utf8');
} catch {
  // First failure this session
}

if (input.stop_hook_active && previous === fingerprint) {
  // Retrying made no progress: let Claude stop, but tell the user
  rmSync(stateFile, { force: true });
  console.log(
    JSON.stringify({
      systemMessage:
        '`npm run check` is still failing and the last attempt made no progress. Run it to see the errors.',
    }),
  );
  process.exit(0);
}

writeFileSync(stateFile, fingerprint);
console.log(
  JSON.stringify({
    decision: 'block',
    reason: `\`npm run check\` failed. Fix these problems before finishing:\n\n${output}`,
  }),
);
