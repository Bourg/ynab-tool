import '@tanstack/react-start/server-only';
import { refreshAccessToken, YnabTokenError } from './auth';
import type { YnabTokens } from './auth';
import { decryptIntegration, sealToken } from './tokens';

import type { User, YnabIntegration } from '~/generated/prisma/client';
import { prisma } from '~/server/db';

// Refresh a little before expiry so a token doesn't lapse mid-request
const REFRESH_MARGIN_MS = 60 * 1000;

async function sealTokens(tokens: YnabTokens) {
  const [accessToken, refreshToken] = await Promise.all([
    sealToken(tokens.accessToken),
    sealToken(tokens.refreshToken),
  ]);
  return { ...tokens, accessToken, refreshToken };
}

/** Stores freshly issued tokens for a user, encrypted, replacing any existing integration. */
export async function saveIntegration(
  userId: User['id'],
  tokens: YnabTokens,
): Promise<void> {
  const data = await sealTokens(tokens);
  await prisma.ynabIntegration.upsert({
    where: { userId },
    create: { ...data, userId },
    update: data,
  });
}

/**
 * Returns the user's integration with decrypted tokens, refreshing the access
 * token first if it expires within a minute. Returns null if the user has no
 * integration, or YNAB rejected the refresh (access revoked) and the
 * integration was deleted: the user must connect again.
 *
 * YNAB rotates refresh tokens, so concurrent requests may race to refresh.
 * The write only succeeds if the stored refresh token is still the one we
 * used; whoever loses re-reads and uses the winner's tokens.
 */
export async function getUsableIntegration(
  userId: User['id'],
  stored: YnabIntegration | null,
): Promise<YnabIntegration | null> {
  if (stored == null) {
    return null;
  }

  if (stored.expiresAt.getTime() - Date.now() > REFRESH_MARGIN_MS) {
    return await decryptIntegration(stored);
  }

  const { refreshToken } = await decryptIntegration(stored);
  let tokens: YnabTokens;
  try {
    tokens = await refreshAccessToken(refreshToken);
  } catch (error) {
    if (!(error instanceof YnabTokenError && error.isInvalidGrant)) {
      throw error;
    }

    // Either another request already rotated this refresh token, or access
    // was revoked. Only delete the integration in the latter case.
    const current = await findIntegration(userId);
    if (current != null && current.refreshToken !== stored.refreshToken) {
      return await decryptIntegration(current);
    }
    await prisma.ynabIntegration.deleteMany({
      where: { userId, refreshToken: stored.refreshToken },
    });
    return null;
  }

  const { count } = await prisma.ynabIntegration.updateMany({
    where: { userId, refreshToken: stored.refreshToken },
    data: await sealTokens(tokens),
  });
  if (count === 0) {
    // Another request refreshed (or the user disconnected) first
    const current = await findIntegration(userId);
    return current == null ? null : await decryptIntegration(current);
  }

  return { ...stored, ...tokens };
}

async function findIntegration(userId: User['id']) {
  return await prisma.ynabIntegration.findUnique({ where: { userId } });
}
