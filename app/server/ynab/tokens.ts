import '@tanstack/react-start/server-only';
import { defaults, seal, unseal } from 'iron-webcrypto';
import { z } from 'zod';

import type { YnabIntegration } from '~/generated/prisma/client';
import config from '~/server/config';

// iron-webcrypto's seal format prefix (Fe26.2*...). Anything else in the token
// columns is a legacy plaintext token from before encryption at rest.
const SEALED_PREFIX = 'Fe26.2*';

export function isSealedToken(stored: string): boolean {
  return stored.startsWith(SEALED_PREFIX);
}

/** Encrypts a YNAB access or refresh token for storage. Sealed tokens don't expire. */
export async function sealToken(token: string): Promise<string> {
  return await seal(token, config.ynab.tokenEncryptionKey, defaults);
}

/**
 * Decrypts a stored YNAB token. Legacy plaintext values are returned as-is;
 * they get re-encrypted the next time the integration is written.
 */
export async function unsealToken(stored: string): Promise<string> {
  if (!isSealedToken(stored)) {
    return stored;
  }

  const token = await unseal(stored, config.ynab.tokenEncryptionKey, defaults);
  return z.string().parse(token);
}

/** The integration row with its tokens decrypted, in the same shape as the stored row. */
export async function decryptIntegration(
  integration: YnabIntegration,
): Promise<YnabIntegration> {
  const [accessToken, refreshToken] = await Promise.all([
    unsealToken(integration.accessToken),
    unsealToken(integration.refreshToken),
  ]);

  return { ...integration, accessToken, refreshToken };
}
