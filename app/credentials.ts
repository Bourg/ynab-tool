import { z } from 'zod';

import { PublicError } from '~/util/errors';

// Shared by the auth server functions (validation) and AuthForm (HTML
// constraints), so this module must stay safe to bundle for the browser.

export const USERNAME_MIN_LENGTH = 3;
export const USERNAME_MAX_LENGTH = 64;
// HTML `pattern` attribute (implicitly anchored) and zod regex
export const USERNAME_PATTERN = '[A-Za-z0-9._\\-]+';
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 1024;

/**
 * Usernames are trimmed, then stored and compared exactly as typed
 * (case-sensitive).
 */
export const signupSchema = z.object({
  username: z
    .string()
    .trim()
    .min(
      USERNAME_MIN_LENGTH,
      `Username must be at least ${USERNAME_MIN_LENGTH} characters`,
    )
    .max(
      USERNAME_MAX_LENGTH,
      `Username must be at most ${USERNAME_MAX_LENGTH} characters`,
    )
    .regex(
      new RegExp(`^${USERNAME_PATTERN}$`),
      'Username may only contain letters, digits, ".", "_" and "-"',
    ),
  password: z
    .string()
    .min(
      PASSWORD_MIN_LENGTH,
      `Password must be at least ${PASSWORD_MIN_LENGTH} characters`,
    )
    .max(
      PASSWORD_MAX_LENGTH,
      `Password must be at most ${PASSWORD_MAX_LENGTH} characters`,
    ),
  signupCode: z.string().trim().min(1, 'Enter your signup code').max(256),
});

/**
 * Deliberately looser than signupSchema so accounts created before these rules
 * can still log in; it only bounds the input size.
 */
export const loginSchema = z.object({
  username: z.string().trim().min(1, 'Enter your username').max(256),
  password: z
    .string()
    .min(1, 'Enter your password')
    .max(PASSWORD_MAX_LENGTH, 'Incorrect username or password'),
});

export type Credentials = z.infer<typeof loginSchema>;

/**
 * Server function validator that reports the first problem as a
 * user-facing PublicError instead of a ZodError (which production masks).
 */
export function credentialsValidator<T extends Credentials>(
  schema: z.ZodType<T>,
) {
  return (input: unknown): T => {
    const result = schema.safeParse(input);
    if (!result.success) {
      throw new PublicError(result.error.issues[0]?.message ?? 'Invalid input');
    }
    return result.data;
  };
}
