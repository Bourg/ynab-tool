import '@tanstack/react-start/server-only';
import { argon2, pbkdf2, randomBytes, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const argon2Async = promisify(argon2);
const pbkdf2Async = promisify(pbkdf2);

// OWASP Password Storage Cheat Sheet: Argon2id with 19 MiB, 2 passes, 1 lane
const CURRENT = {
  memoryKiB: 19456,
  passes: 2,
  parallelism: 1,
  saltBytes: 16,
  tagBytes: 32,
};

// Refuse to run hashes whose parameters would tie up the server
const LIMITS = { memoryKiB: 1 << 20, passes: 20, parallelism: 16 };

/*
 * Stored formats (one string per user, in User.passwordHash):
 *
 * - Argon2id, PHC string format; salt and hash are unpadded standard base64:
 *     $argon2id$v=19$m=<KiB>,t=<passes>,p=<lanes>$<salt>$<hash>
 *
 * - Legacy PBKDF2-SHA512, written by the 20261217000000 migration from the old
 *   hashedPassword and salt columns:
 *     $pbkdf2-sha512$i=<iterations>,l=<key bytes>$<salt>$<hex hash>
 *   <salt> is used verbatim as a UTF-8 string (the old code generated 32 random
 *   bytes, hex-encoded them, and passed the hex string itself to pbkdf2).
 *   Verifying one always reports needsRehash.
 */

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(CURRENT.saltBytes);
  const hash = await argon2Async('argon2id', {
    message: password,
    nonce: salt,
    memory: CURRENT.memoryKiB,
    passes: CURRENT.passes,
    parallelism: CURRENT.parallelism,
    tagLength: CURRENT.tagBytes,
  });

  return [
    '',
    'argon2id',
    'v=19',
    `m=${CURRENT.memoryKiB},t=${CURRENT.passes},p=${CURRENT.parallelism}`,
    b64(salt),
    b64(hash),
  ].join('$');
}

export interface VerifyResult {
  matches: boolean;
  /** The hash uses an old algorithm or parameters: store a fresh hashPassword() */
  needsRehash: boolean;
}

/** Checks a password against a stored hash in any supported format. */
export async function verifyPassword(
  password: string,
  storedHash: string,
): Promise<VerifyResult> {
  const [empty, algorithm, ...rest] = storedHash.split('$');
  if (empty === '' && algorithm === 'argon2id' && rest.length === 4) {
    return await verifyArgon2id(password, rest);
  }
  if (empty === '' && algorithm === 'pbkdf2-sha512' && rest.length === 3) {
    return await verifyPbkdf2(password, rest);
  }
  throw new Error('Unrecognized password hash format');
}

let dummyHash: Promise<string> | undefined;

/**
 * Burns the same time as checking a real Argon2id hash, so a login attempt
 * for a username that doesn't exist takes as long as one that does.
 */
export async function verifyDummyPassword(password: string): Promise<void> {
  dummyHash ??= hashPassword(randomBytes(32).toString('base64'));
  await verifyPassword(password, await dummyHash);
}

async function verifyArgon2id(
  password: string,
  [version, params, saltB64, hashB64]: string[],
): Promise<VerifyResult> {
  if (version !== 'v=19') {
    throw new Error('Unsupported Argon2 version');
  }
  const { m, t, p } = parseParams(params, ['m', 't', 'p']);
  if (m > LIMITS.memoryKiB || t > LIMITS.passes || p > LIMITS.parallelism) {
    throw new Error('Argon2 parameters out of range');
  }
  const salt = Buffer.from(saltB64, 'base64');
  const expected = Buffer.from(hashB64, 'base64');

  const actual = await argon2Async('argon2id', {
    message: password,
    nonce: salt,
    memory: m,
    passes: t,
    parallelism: p,
    tagLength: expected.length,
  });

  return {
    matches: safeEqual(actual, expected),
    needsRehash:
      m !== CURRENT.memoryKiB ||
      t !== CURRENT.passes ||
      p !== CURRENT.parallelism ||
      salt.length !== CURRENT.saltBytes ||
      expected.length !== CURRENT.tagBytes,
  };
}

async function verifyPbkdf2(
  password: string,
  [params, salt, hashHex]: string[],
): Promise<VerifyResult> {
  const { i, l } = parseParams(params, ['i', 'l']);
  if (i > 10_000_000 || l > 1024) {
    throw new Error('PBKDF2 parameters out of range');
  }
  const expected = Buffer.from(hashHex, 'hex');
  const actual = await pbkdf2Async(password, salt, i, l, 'sha512');

  return { matches: safeEqual(actual, expected), needsRehash: true };
}

function parseParams<K extends string>(
  params: string,
  keys: K[],
): Record<K, number> {
  const entries = new Map(
    params.split(',').map((pair) => pair.split('=') as [string, string]),
  );
  const result = {} as Record<K, number>;
  for (const key of keys) {
    const value = Number(entries.get(key));
    if (!Number.isSafeInteger(value) || value < 1) {
      throw new Error(`Invalid password hash parameter ${key}`);
    }
    result[key] = value;
  }
  return result;
}

function safeEqual(a: Buffer, b: Buffer): boolean {
  return a.length === b.length && a.length > 0 && timingSafeEqual(a, b);
}

function b64(bytes: Buffer): string {
  return bytes.toString('base64').replace(/=+$/, '');
}
