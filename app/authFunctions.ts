import { createServerFn } from '@tanstack/react-start';

import { authMiddleware } from './middleware';
import { clearSession, revokeAllSessions } from './server/session';

/** Logs out this browser by clearing the session cookie. */
export const logout = createServerFn({ method: 'POST' }).handler(() => {
  clearSession();
});

/**
 * Logs out every browser signed in as the current user (including this one)
 * by bumping the user's sessionVersion.
 */
export const logoutEverywhere = createServerFn({ method: 'POST' })
  .middleware([authMiddleware])
  .handler(async ({ context: { user } }) => {
    await revokeAllSessions(user.id);
    clearSession();
  });
