import '@tanstack/react-start/server-only';

import { prisma } from './db';
import { hashPassword, verifyDummyPassword, verifyPassword } from './password';

import type { Credentials } from '~/credentials';
import { Prisma } from '~/generated/prisma/client';
import type { User } from '~/generated/prisma/client';
import { PublicError } from '~/util/errors';

const LOGIN_FAILED = 'Incorrect username or password';

/**
 * Checks credentials. Unknown usernames take as long as wrong passwords and
 * fail with the same message. Upgrades legacy or outdated hashes on success.
 */
export async function authenticate({
  username,
  password,
}: Credentials): Promise<Pick<User, 'id' | 'sessionVersion'>> {
  const user = await prisma.user.findUnique({
    where: { username },
    select: { id: true, passwordHash: true, sessionVersion: true },
  });
  if (user == null) {
    await verifyDummyPassword(password);
    throw new PublicError(LOGIN_FAILED);
  }

  const { matches, needsRehash } = await verifyPassword(
    password,
    user.passwordHash,
  );
  if (!matches) {
    throw new PublicError(LOGIN_FAILED);
  }

  if (needsRehash) {
    await prisma.user.update({
      where: { id: user.id },
      data: { passwordHash: await hashPassword(password) },
    });
  }

  return user;
}

export async function createUser({
  username,
  password,
}: Credentials): Promise<Pick<User, 'id' | 'sessionVersion'>> {
  const passwordHash = await hashPassword(password);
  try {
    return await prisma.user.create({
      data: { username, passwordHash },
      select: { id: true, sessionVersion: true },
    });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    ) {
      throw new PublicError('That username is taken');
    }
    throw error;
  }
}

/**
 * Runs a server function body, letting PublicErrors through and replacing any
 * other error with a generic message so internals never reach the browser,
 * even in development where the global error masking (app/start.ts) is off.
 */
export async function withSafeErrors<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof PublicError) {
      throw error;
    }
    console.error(error);
    // No `cause` on purpose: it would be serialized to the browser
    // eslint-disable-next-line preserve-caught-error
    throw new Error('Something went wrong. Please try again.');
  }
}
