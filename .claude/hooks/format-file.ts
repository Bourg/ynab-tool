/**
 * PostToolUse hook (Edit|Write|MultiEdit): formats the file Claude just wrote
 * and applies ESLint autofixes. Lint errors that can't be fixed automatically
 * are reported back to Claude (exit code 2) so it fixes them right away.
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

const LINTABLE = new Set(['.js', '.mjs', '.cjs', '.ts', '.tsx']);

const projectDir = process.env.CLAUDE_PROJECT_DIR ?? process.cwd();

/**
 * The checkout the file belongs to: the nearest folder above it with a
 * package.json. Usually the project itself, but files in a git worktree
 * (e.g. under .claude/worktrees/) must use that worktree's tools and config,
 * or imports like `~/…` resolve against the wrong tree.
 */
function packageRootOf(file: string): string {
  let dir = path.dirname(file);
  while (dir.startsWith(projectDir)) {
    if (existsSync(path.join(dir, 'package.json'))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return projectDir;
}

let root = projectDir;
const bin = (name: string) => path.join(root, 'node_modules', '.bin', name);

function run(command: string, args: string[]) {
  return spawnSync(command, args, { cwd: root, encoding: 'utf8' });
}

async function readStdin(): Promise<string> {
  let data = '';
  for await (const chunk of process.stdin) data += chunk;
  return data;
}

const input = JSON.parse(await readStdin()) as {
  tool_input?: { file_path?: string };
};
const filePath = input.tool_input?.file_path;

const relative = filePath ? path.relative(projectDir, filePath) : '';
if (
  !filePath ||
  !existsSync(filePath) ||
  relative.startsWith('..') ||
  path.isAbsolute(relative)
) {
  process.exit(0); // Not a project file
}

root = packageRootOf(filePath);

if (!existsSync(bin('prettier'))) {
  console.error('Dependencies are not installed; run `npm install`.');
  process.exit(2);
}

const ext = path.extname(filePath);

if (ext === '.prisma') {
  run(bin('prisma'), ['format', '--schema', filePath]);
  process.exit(0);
}

if (LINTABLE.has(ext)) {
  const eslint = run(bin('eslint'), ['--fix', '--no-warn-ignored', filePath]);
  // Format after autofixing so Prettier has the final say on layout
  run(bin('prettier'), ['--write', '--ignore-unknown', filePath]);
  if (eslint.status !== 0) {
    console.error(
      `ESLint found problems in ${relative} it could not fix:\n${eslint.stdout}${eslint.stderr}`,
    );
    process.exit(2);
  }
} else {
  run(bin('prettier'), ['--write', '--ignore-unknown', filePath]);
}
