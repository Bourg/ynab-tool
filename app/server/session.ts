import '@tanstack/react-start/server-only';
import { getCookie, setCookie } from '@tanstack/react-start/server';
import { defaults, seal, unseal } from 'iron-webcrypto';
import { z } from 'zod';

import config from './config';

import type { User } from '~/generated/prisma/client';

const COOKIE_NAME = 'ynab-tool-session';
const MAX_AGE_SECONDS = 60 * 60 * 24 * 30; // 30 days

const sessionDataSchema = z.object({
  userId: z.number().int().optional(),
});

export type Session = z.infer<typeof sessionDataSchema>;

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

export function getLoggedInUserId(session: Session): User['id'] | null {
  return session.userId ?? null;
}

export async function setLoggedIn(
  session: Session,
  userId: User['id'],
): Promise<void> {
  await saveSession({ ...session, userId });
}

async function saveSession(session: Session): Promise<void> {
  const sealed = await seal(session, config.session.secret, {
    ...defaults,
    ttl: MAX_AGE_SECONDS * 1000,
  });

  setCookie(COOKIE_NAME, sealed, {
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path: '/',
    maxAge: MAX_AGE_SECONDS,
  });
}
