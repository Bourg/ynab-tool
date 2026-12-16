import { redirect } from '@tanstack/react-router';
import { createMiddleware } from '@tanstack/react-start';

import { prisma } from './server/db';
import { getAuthenticatedUser } from './server/session';
import { refreshAccessToken } from './server/ynab/auth';

export const authMiddleware = createMiddleware({ type: 'function' }).server(
  async ({ next }) => {
    // Also clears the cookie if the session is invalid or was revoked
    const user = await getAuthenticatedUser();
    if (user == null) {
      throw redirect({ to: '/login' });
    }

    return await next({ context: { user } });
  },
);

export const ynabIntegrationMiddleware = createMiddleware({ type: 'function' })
  .middleware([authMiddleware])
  .server(async ({ next, context: { user } }) => {
    let { ynabIntegration } = user;
    if (ynabIntegration == null) {
      throw redirect({ to: '/ynab/connect' });
    }

    // TODO this is kind of jank - make a better refresh detector
    // TODO where should I even do this...?
    if (ynabIntegration.expiresAt < new Date()) {
      const refreshedToken = await refreshAccessToken(
        ynabIntegration.refreshToken,
      );

      ynabIntegration = await prisma.ynabIntegration.update({
        where: { userId: user.id },
        data: refreshedToken,
      });
      user.ynabIntegration = ynabIntegration;
    }

    return await next({ context: { ynabIntegration } });
  });
