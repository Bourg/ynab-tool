import '@tanstack/react-start/server-only';
import {
  deleteCookie,
  getCookie,
  setCookie,
} from '@tanstack/react-start/server';
import { defaults, seal, unseal } from 'iron-webcrypto';
import { z } from 'zod';

import config from './config';
import { prisma } from './db';

import type { User, YnabIntegration } from '~/generated/prisma/client';

const COOKIE_NAME = 'ynab-tool-session';
const MAX_AGE_SECONDS = 60 * 60 * 24 * 30; // 30 days
const COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: 'lax',
  path: '/',
} as const;

const sessionDataSchema = z.object({
  userId: z.number().int().optional(),
  // Absent in cookies sealed before session revocation existed: treated as 0
  sessionVersion: z.number().int().optional(),
});

export type Session = z.infer<typeof sessionDataSchema>;

export type AuthenticatedUser = User & {
  ynabIntegration: YnabIntegration | null;
};

/** Reads the encrypted session cookie. Missing, tampered or expired cookies give an empty session. */
export async function getSession(): Promise<Session> {
  const sealed = getCookie(COOKIE_NAME);
  if (!sealed) {
    return {};
  }

  try {
    const data = await unseal(sealed, config.session.secret, defaults);
    return sessionDataSchema.parse(data);
  } catch {
    return {};
  }
}

/**
 * The user ID in the cookie. This alone does NOT check that the session is
 * still valid (not revoked): use getAuthenticatedUser() for that.
 */
export function getLoggedInUserId(session: Session): User['id'] | null {
  return session.userId ?? null;
}

/**
 * Reads the session cookie, loads its user (with ynabIntegration) and checks
 * the cookie's sessionVersion against the user's current one. Returns null if
 * there is no valid session, and clears a cookie that is invalid or revoked.
 */
export async function getAuthenticatedUser(): Promise<AuthenticatedUser | null> {
  const session = await getSession();
  const userId = getLoggedInUserId(session);
  if (userId == null) {
    if (getCookie(COOKIE_NAME)) {
      clearSession();
    }
    return null;
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { ynabIntegration: true },
  });
  if (user == null || user.sessionVersion !== (session.sessionVersion ?? 0)) {
    clearSession();
    return null;
  }

  return user;
}

export async function setLoggedIn(
  user: Pick<User, 'id' | 'sessionVersion'>,
): Promise<void> {
  await saveSession({ userId: user.id, sessionVersion: user.sessionVersion });
}

/** Logs out this browser by deleting the session cookie. */
export function clearSession(): void {
  deleteCookie(COOKIE_NAME, COOKIE_OPTIONS);
}

/**
 * Invalidates every existing session for the user ("log out everywhere") by
 * bumping sessionVersion. Returns the new version.
 */
export async function revokeAllSessions(userId: User['id']): Promise<number> {
  const { sessionVersion } = await prisma.user.update({
    where: { id: userId },
    data: { sessionVersion: { increment: 1 } },
    select: { sessionVersion: true },
  });
  return sessionVersion;
}

async function saveSession(session: Session): Promise<void> {
  const sealed = await seal(session, config.session.secret, {
    ...defaults,
    ttl: MAX_AGE_SECONDS * 1000,
  });

  setCookie(COOKIE_NAME, sealed, {
    ...COOKIE_OPTIONS,
    maxAge: MAX_AGE_SECONDS,
  });
}
