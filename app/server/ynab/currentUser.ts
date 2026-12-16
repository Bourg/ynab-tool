import '@tanstack/react-start/server-only';
import type { User } from '~/generated/prisma/client';
import { prisma } from '~/server/db';
import { getLoggedInUserId, getSession } from '~/server/session';

/**
 * The logged-in user for the YNAB OAuth route handlers, or null.
 * TODO(integration): swap for workstream B's session-version-checked helper.
 */
export async function getCurrentUser(): Promise<User | null> {
  const userId = getLoggedInUserId(await getSession());
  if (userId == null) {
    return null;
  }

  return await prisma.user.findUnique({ where: { id: userId } });
}
