import '@tanstack/react-start/server-only';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

import {
  deleteCookie,
  getCookie,
  setCookie,
} from '@tanstack/react-start/server';
import { defaults, seal, unseal } from 'iron-webcrypto';
import { z } from 'zod';

import { getAuthorizeUrl } from './auth';

import type { User } from '~/generated/prisma/client';
import config from '~/server/config';

const COOKIE_NAME = 'ynab-oauth';
const COOKIE_PATH = '/ynab';
const MAX_AGE_SECONDS = 10 * 60;

const pendingAuthorizationSchema = z.object({
  userId: z.number().int(),
  state: z.string().min(1),
  codeVerifier: z.string().min(43).max(128),
});

type PendingAuthorization = z.infer<typeof pendingAuthorizationSchema>;

/**
 * Starts the YNAB OAuth flow for a user: stores a fresh `state` and PKCE
 * `code_verifier` in a short-lived sealed cookie and returns the YNAB
 * authorize URL to send the browser to.
 */
export async function beginAuthorization(userId: User['id']): Promise<string> {
  const pending: PendingAuthorization = {
    userId,
    state: randomToken(),
    codeVerifier: randomToken(),
  };

  const sealed = await seal(pending, config.session.secret, {
    ...defaults,
    ttl: MAX_AGE_SECONDS * 1000,
  });
  setCookie(COOKIE_NAME, sealed, {
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path: COOKIE_PATH,
    maxAge: MAX_AGE_SECONDS,
  });

  return getAuthorizeUrl({
    state: pending.state,
    codeChallenge: codeChallengeFor(pending.codeVerifier),
  });
}

/**
 * Consumes the pending-authorization cookie (it is always deleted) and checks
 * it against the callback's `state` and the logged-in user. Returns the PKCE
 * code verifier to send with the token exchange, or null if the callback
 * doesn't belong to an authorization this browser started.
 */
export async function completeAuthorization({
  userId,
  state,
}: {
  userId: User['id'];
  state: string | null;
}): Promise<{ codeVerifier: string } | null> {
  const pending = await readPendingAuthorization();
  deleteCookie(COOKIE_NAME, { path: COOKIE_PATH });

  if (
    pending == null ||
    state == null ||
    pending.userId !== userId ||
    !constantTimeEqual(pending.state, state)
  ) {
    return null;
  }

  return { codeVerifier: pending.codeVerifier };
}

async function readPendingAuthorization(): Promise<PendingAuthorization | null> {
  const sealed = getCookie(COOKIE_NAME);
  if (!sealed) {
    return null;
  }

  try {
    const data = await unseal(sealed, config.session.secret, defaults);
    return pendingAuthorizationSchema.parse(data);
  } catch {
    // Tampered, expired or malformed
    return null;
  }
}

/** 32 random bytes, base64url: a 43-character PKCE-compliant verifier / state. */
function randomToken(): string {
  return randomBytes(32).toString('base64url');
}

function codeChallengeFor(codeVerifier: string): string {
  return createHash('sha256').update(codeVerifier).digest('base64url');
}

function constantTimeEqual(a: string, b: string): boolean {
  const aBytes = Buffer.from(a);
  const bBytes = Buffer.from(b);
  return aBytes.length === bBytes.length && timingSafeEqual(aBytes, bBytes);
}
