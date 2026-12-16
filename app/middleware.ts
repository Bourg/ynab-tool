import { redirect } from '@tanstack/react-router';
import { createMiddleware } from '@tanstack/react-start';

import { prisma } from './server/db';
import { getLoggedInUserId, getSession } from './server/session';
import { getUsableIntegration } from './server/ynab/integration';

export const authMiddleware = createMiddleware({ type: 'function' }).server(
  async ({ next }) => {
    const session = await getSession();
    const userId = getLoggedInUserId(session);
    if (userId == null) {
      throw redirect({ to: '/login' });
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { ynabIntegration: true },
    });
    if (user == null) {
      throw redirect({ to: '/login' });
    }

    return await next({ context: { user } });
  },
);

export const ynabIntegrationMiddleware = createMiddleware({ type: 'function' })
  .middleware([authMiddleware])
  .server(async ({ next, context: { user } }) => {
    // Decrypted tokens, refreshed if about to expire; null if never connected
    // or YNAB revoked access
    const ynabIntegration = await getUsableIntegration(
      user.id,
      user.ynabIntegration,
    );
    if (ynabIntegration == null) {
      // /ynab/connect is a server route, so load it as a full document
      throw redirect({ to: '/ynab/connect', reloadDocument: true });
    }

    return await next({ context: { ynabIntegration } });
  });
