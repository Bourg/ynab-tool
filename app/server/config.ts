import '@tanstack/react-start/server-only';
import { config as configDotenv } from 'dotenv';
import { z } from 'zod';

configDotenv({ quiet: true });

// iron-webcrypto refuses keys shorter than 32 characters
const secret = z.string().min(32, 'must be at least 32 characters');

const configSchema = z.object({
  app: z.object({
    // Public origin of the app, e.g. https://ynab.example.com. Used to build
    // the OAuth redirect URI server-side instead of trusting the browser.
    origin: z.url().transform((url) => new URL(url).origin),
  }),
  database: z.object({
    url: z.string().min(1),
  }),
  ynab: z.object({
    // Base URL of YNAB's API. Only changed to point at a fake YNAB in tests.
    apiUrl: z.url().default('https://api.ynab.com/v1'),
    oauth: z.object({
      authorizeUri: z.url(),
      tokenUri: z.url(),
      clientId: z.string().min(1),
      clientSecret: z.string().min(1),
    }),
    // Encrypts YNAB access and refresh tokens at rest
    tokenEncryptionKey: secret,
  }),
  session: z.object({
    secret,
  }),
  signup: z.object({
    // What people must enter to create an account. Unset means nobody can sign
    // up, so forgetting it never leaves a public deployment open. Long because
    // nothing limits how often someone can guess.
    code: z.string().min(16, 'must be at least 16 characters').optional(),
  }),
});

const parsed = configSchema.safeParse({
  app: { origin: process.env.APP_ORIGIN },
  database: { url: process.env.DATABASE_URL },
  ynab: {
    apiUrl: process.env.YNAB_API_URL || undefined,
    oauth: {
      authorizeUri: process.env.YNAB_AUTHORIZE_URI,
      tokenUri: process.env.YNAB_TOKEN_URI,
      clientId: process.env.YNAB_CLIENT_ID,
      clientSecret: process.env.YNAB_CLIENT_SECRET,
    },
    tokenEncryptionKey: process.env.TOKEN_ENCRYPTION_KEY,
  },
  session: { secret: process.env.SESSION_SECRET },
  signup: { code: process.env.SIGNUP_CODE || undefined },
});

if (!parsed.success) {
  throw new Error(`Invalid configuration:\n${z.prettifyError(parsed.error)}`);
}

const config = parsed.data;

export default config;
