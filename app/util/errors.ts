/**
 * An error whose message is safe to show to the user.
 *
 * In production, server functions replace every other error with a generic
 * message before it reaches the browser (see app/start.ts), so throw this
 * for expected failures the user should read, e.g. "That username is taken".
 */
export class PublicError extends Error {
  override name = 'PublicError';
}
