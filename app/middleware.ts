import { redirect } from '@tanstack/react-router';
import { createMiddleware } from '@tanstack/react-start';

import { getAuthenticatedUser } from './server/session';
import { getUsableIntegration } from './server/ynab/integration';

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
