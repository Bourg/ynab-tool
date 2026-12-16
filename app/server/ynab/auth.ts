import '@tanstack/react-start/server-only';
import config from '~/server/config';
import { getRedirectUri, tokenResponseValidator } from '~/util/ynab';

export interface AccessTokenProps {
  code: string;
  origin: string;
}

export async function getAccessToken(props: AccessTokenProps) {
  return fetchAndParseAccessToken(getAccessTokenParams(props));
}

export async function refreshAccessToken(refreshToken: string) {
  return fetchAndParseAccessToken(getRefreshTokenParams(refreshToken));
}

function getAccessTokenParams({ code, origin }: AccessTokenProps) {
  const params = new URLSearchParams();
  params.set('client_id', config.ynab.oauth.clientId);
  params.set('client_secret', config.ynab.oauth.clientSecret);
  params.set('redirect_uri', getRedirectUri({ origin }));
  params.set('grant_type', 'authorization_code');
  params.set('code', code);

  return params;
}

function getRefreshTokenParams(refreshToken: string) {
  const params = new URLSearchParams();
  params.set('client_id', config.ynab.oauth.clientId);
  params.set('client_secret', config.ynab.oauth.clientSecret);
  params.set('grant_type', 'refresh_token');
  params.set('refresh_token', refreshToken);

  return params;
}

async function fetchAndParseAccessToken(params: URLSearchParams) {
  const { created_at, expires_in, access_token, refresh_token } =
    await fetchToken(params);

  const createdAt = new Date(created_at * 1000);
  const expiresAt = new Date(createdAt);
  expiresAt.setSeconds(expiresAt.getSeconds() + expires_in);

  return {
    accessToken: access_token,
    refreshToken: refresh_token,
    createdAt: createdAt,
    expiresAt: expiresAt,
  };
}

async function fetchToken(params: URLSearchParams) {
  // Credentials go in the form-encoded body, not the query string
  const tokenResponse = await fetch(config.ynab.oauth.tokenUri, {
    method: 'POST',
    body: params,
  });
  if (!tokenResponse.ok) {
    throw new Error('Failed to get access token');
  }

  return await tokenResponse
    .json()
    .then((json) => tokenResponseValidator.parse(json));
}
