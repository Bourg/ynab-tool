import { isNotFound, isRedirect } from '@tanstack/react-router';
import {
  createCsrfMiddleware,
  createMiddleware,
  createStart,
} from '@tanstack/react-start';

import { PublicError } from '~/util/errors';

const GENERIC_ERROR_MESSAGE = 'Something went wrong. Please try again.';

/**
 * Rejects cross-site calls to server functions. Start adds this by default,
 * but only when there is no start.ts, so it has to be listed here.
 */
const csrfMiddleware = createCsrfMiddleware({
  filter: (ctx) => ctx.handlerType === 'serverFn',
});

/**
 * Keeps internal error details (Prisma, YNAB, stack traces) out of the
 * browser in production. Server function errors travel to the client in RPC
 * responses and in SSR hydration data, so everything except redirects,
 * not-found and PublicError is logged here and replaced with a generic
 * message. In development, errors pass through untouched for debugging.
 */
const maskErrorsMiddleware = createMiddleware({ type: 'function' }).server(
  async ({ next }) => {
    try {
      return await next();
    } catch (error) {
      if (
        !import.meta.env.PROD ||
        isRedirect(error) ||
        isNotFound(error) ||
        error instanceof PublicError
      ) {
        throw error;
      }

      console.error('Server function failed:', error);
      // No `cause`: it would be serialized to the browser along with the
      // error, which is exactly what this middleware exists to prevent.
      // eslint-disable-next-line preserve-caught-error
      throw new Error(GENERIC_ERROR_MESSAGE);
    }
  },
);

export const startInstance = createStart(() => ({
  requestMiddleware: [csrfMiddleware],
  functionMiddleware: [maskErrorsMiddleware],
}));
