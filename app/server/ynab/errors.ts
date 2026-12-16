import '@tanstack/react-start/server-only';
import { isNotFound, isRedirect, notFound } from '@tanstack/react-router';

import { PlanNotFoundError, YnabSyncError } from '~/server/ynab/data';
import { PublicError } from '~/util/errors';

/**
 * Turns an error from the data layer into one that's safe to send to the
 * browser: redirects and not-found pass through, `PlanNotFoundError` becomes
 * `notFound()`, `YnabSyncError` keeps its short message, and anything else
 * (Prisma, network, ...) becomes `fallback`, both as `PublicError`. Details are logged server-side.
 */
export function toClientError(error: unknown, fallback: string): unknown {
  if (isRedirect(error) || isNotFound(error)) {
    return error;
  }
  if (error instanceof PlanNotFoundError) {
    return notFound();
  }
  console.error(fallback, error);
  if (error instanceof YnabSyncError) {
    return new PublicError(error.message);
  }
  return new PublicError(fallback);
}
