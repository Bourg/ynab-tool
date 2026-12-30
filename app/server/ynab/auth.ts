import '@tanstack/react-start/server-only';
import { z } from 'zod';

import config from '~/server/config';

const TOKEN_REQUEST_TIMEOUT_MS = 10_000;

const tokenResponseSchema = z.object({
  access_token: z.string(),
  token_type: z.literal('Bearer'),
  refresh_token: z.string(),
  expires_in: z.number(),
  scope: z.string().optional(),
  created_at: z.number(),
});

const tokenErrorResponseSchema = z.object({ error: z.string() });

export interface YnabTokens {
  accessToken: string;
  refreshToken: string;
  createdAt: Date;
  expiresAt: Date;
}

/**
 * The YNAB token endpoint rejected a request. `code` is the OAuth error code
 * YNAB returned (e.g. `invalid_grant`), if any. Never carries secrets or tokens.
 */
export class YnabTokenError extends Error {
  readonly status: number;
  readonly code: string | undefined;

  constructor(status: number, code: string | undefined) {
    super(
      `YNAB token request failed with status ${status}${code ? ` (${code})` : ''}`,
    );
    this.name = 'YnabTokenError';
    this.status = status;
    this.code = code;
  }

  /** The grant (authorization code or refresh token) is invalid, expired or revoked. */
  get isInvalidGrant(): boolean {
    return this.code === 'invalid_grant';
  }
}

/** The redirect URI registered with YNAB, built from config, never from the request. */
export function getRedirectUri(): string {
  return `${config.app.origin}/ynab/redirect`;
}

export function getAuthorizeUrl({
  state,
  codeChallenge,
}: {
  state: string;
  codeChallenge: string;
}): string {
  const url = new URL(config.ynab.oauth.authorizeUri);
  url.searchParams.set('client_id', config.ynab.oauth.clientId);
  url.searchParams.set('redirect_uri', getRedirectUri());
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('state', state);
  url.searchParams.set('code_challenge', codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');

  return url.toString();
}

export async function exchangeAuthorizationCode({
  code,
  codeVerifier,
}: {
  code: string;
  codeVerifier: string;
}): Promise<YnabTokens> {
  return await requestTokens({
    grant_type: 'authorization_code',
    code,
    code_verifier: codeVerifier,
    redirect_uri: getRedirectUri(),
  });
}

export async function refreshAccessToken(
  refreshToken: string,
): Promise<YnabTokens> {
  return await requestTokens({
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
  });
}

async function requestTokens(
  grantParams: Record<string, string>,
): Promise<YnabTokens> {
  // Credentials go in the form-encoded body, not the query string
  const body = new URLSearchParams({
    client_id: config.ynab.oauth.clientId,
    client_secret: config.ynab.oauth.clientSecret,
    ...grantParams,
  });

  const response = await fetch(config.ynab.oauth.tokenUri, {
    method: 'POST',
    body,
    signal: AbortSignal.timeout(TOKEN_REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new YnabTokenError(response.status, await readErrorCode(response));
  }

  const parsed = tokenResponseSchema.safeParse(await response.json());
  if (!parsed.success) {
    // Don't include the payload: it may contain tokens
    throw new Error('YNAB token response had an unexpected shape');
  }

  const { access_token, refresh_token, created_at, expires_in } = parsed.data;
  const createdAt = new Date(created_at * 1000);
  const expiresAt = new Date(createdAt.getTime() + expires_in * 1000);

  return {
    accessToken: access_token,
    refreshToken: refresh_token,
    createdAt,
    expiresAt,
  };
}

async function readErrorCode(response: Response): Promise<string | undefined> {
  try {
    const parsed = tokenErrorResponseSchema.safeParse(await response.json());
    return parsed.success ? parsed.data.error : undefined;
  } catch {
    return undefined;
  }
}
