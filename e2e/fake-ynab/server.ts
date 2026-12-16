/**
 * A fake YNAB for the end-to-end suite: OAuth (authorize + token, with PKCE
 * and rotating refresh tokens), the two plan endpoints the app uses (with
 * delta sync), and a control API under /__control for the fixtures.
 *
 * Everything is in memory and scoped to a "fake user" that each test creates.
 * The browser says which fake user is logging in with the `fake-ynab-user`
 * cookie, which the fixture sets in that test's browser context.
 */
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';

import type {
  Account,
  CategoryBase,
  CurrencyFormat,
  PlanDetailResponse,
  PlanSummaryResponse,
} from 'ynab';

import {
  FAKE_CLIENT_ID,
  FAKE_CLIENT_SECRET,
  FAKE_USER_COOKIE,
} from '../support/env';

import type {
  AccountInput,
  ApiRequest,
  CategoryInput,
  FakeAccount,
  FakeCategory,
  FakeFlags,
  FakePlan,
  Grant,
  PlanInput,
} from './types';

interface FakeUser {
  key: string;
  plans: Map<string, FakePlan>;
  /** YNAB's server_knowledge: bumped on every change */
  knowledge: number;
  flags: FakeFlags;
  grants: Grant[];
  requests: ApiRequest[];
}

interface AuthCode {
  userKey: string;
  redirectUri: string;
  codeChallenge: string;
}

interface AccessToken {
  userKey: string;
  expiresAt: number;
  revoked: boolean;
}

interface RefreshToken {
  userKey: string;
  /** Rotated away (used once) or revoked */
  spent: boolean;
}

const users = new Map<string, FakeUser>();
const authCodes = new Map<string, AuthCode>();
const accessTokens = new Map<string, AccessToken>();
const refreshTokens = new Map<string, RefreshToken>();

// ---------------------------------------------------------------------------
// Plan data
// ---------------------------------------------------------------------------

function toFakeAccount(input: AccountInput, knowledge: number): FakeAccount {
  return {
    id: input.id ?? randomUUID(),
    name: input.name,
    type: input.type ?? 'checking',
    balance: input.balance ?? 0,
    closed: input.closed ?? false,
    deleted: false,
    changedAt: knowledge,
  };
}

function toFakeCategory(input: CategoryInput, knowledge: number): FakeCategory {
  return {
    id: input.id ?? randomUUID(),
    name: input.name,
    balance: input.balance ?? 0,
    hidden: input.hidden ?? false,
    internal: input.internal ?? false,
    groupName: input.groupName ?? 'Bills',
    deleted: false,
    changedAt: knowledge,
  };
}

function currencyFormat(isoCode: string): CurrencyFormat {
  return {
    iso_code: isoCode,
    example_format: '123,456.78',
    decimal_digits: 2,
    decimal_separator: '.',
    symbol_first: true,
    group_separator: ',',
    currency_symbol: '$',
    display_symbol: true,
  };
}

function toApiAccount(account: FakeAccount): Account {
  return {
    id: account.id,
    name: account.name,
    type: account.type,
    on_budget: true,
    closed: account.closed,
    balance: account.balance,
    cleared_balance: account.balance,
    uncleared_balance: 0,
    transfer_payee_id: null,
    deleted: account.deleted,
  };
}

function toApiCategory(category: FakeCategory): CategoryBase {
  return {
    id: category.id,
    category_group_id: `group-${category.groupName}`,
    category_group_name: category.groupName,
    name: category.name,
    hidden: category.hidden,
    internal: category.internal,
    budgeted: 0,
    activity: 0,
    balance: category.balance,
    deleted: category.deleted,
  };
}

function planSummaries(user: FakeUser): PlanSummaryResponse {
  return {
    data: {
      plans: [...user.plans.values()].map((plan) => ({
        id: plan.id,
        name: plan.name,
        currency_format: currencyFormat(plan.isoCurrencyCode),
      })),
    },
  };
}

/** The whole plan, or only what changed after `since` (YNAB delta sync). */
function planDetail(
  user: FakeUser,
  plan: FakePlan,
  since: number | null,
): PlanDetailResponse {
  const changed = <T extends { changedAt: number; deleted: boolean }>(
    items: T[],
  ) =>
    since == null
      ? items.filter((item) => !item.deleted)
      : items.filter((item) => item.changedAt > since);

  return {
    data: {
      plan: {
        id: plan.id,
        name: plan.name,
        currency_format: currencyFormat(plan.isoCurrencyCode),
        accounts: changed(plan.accounts).map(toApiAccount),
        categories: changed(plan.categories).map(toApiCategory),
      },
      server_knowledge: user.knowledge,
    },
  };
}

// ---------------------------------------------------------------------------
// HTTP helpers
// ---------------------------------------------------------------------------

async function readBody(req: IncomingMessage): Promise<string> {
  let body = '';
  for await (const chunk of req) body += chunk;
  return body;
}

function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

function redirect(res: ServerResponse, location: string) {
  res.writeHead(302, { location });
  res.end();
}

/** YNAB's API error body: { error: { id, name, detail } } */
function apiError(res: ServerResponse, status: number, name: string) {
  send(res, status, { error: { id: String(status), name, detail: name } });
}

function cookie(req: IncomingMessage, name: string): string | undefined {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const [key, ...value] = part.trim().split('=');
    if (key === name) return decodeURIComponent(value.join('='));
  }
  return undefined;
}

const token = (prefix: string) =>
  `${prefix}-${randomBytes(16).toString('hex')}`;

function issueTokens(user: FakeUser) {
  const accessToken = token('at');
  const refreshToken = token('rt');
  const expiresIn = user.flags.tokenLifetimeSeconds ?? 7200;
  accessTokens.set(accessToken, {
    userKey: user.key,
    expiresAt: Date.now() + expiresIn * 1000,
    revoked: false,
  });
  refreshTokens.set(refreshToken, { userKey: user.key, spent: false });
  return {
    access_token: accessToken,
    token_type: 'Bearer',
    expires_in: expiresIn,
    refresh_token: refreshToken,
    scope: 'read-only',
    created_at: Math.floor(Date.now() / 1000),
  };
}

// ---------------------------------------------------------------------------
// OAuth
// ---------------------------------------------------------------------------

function authorize(req: IncomingMessage, res: ServerResponse, url: URL) {
  const params = url.searchParams;
  const user = users.get(cookie(req, FAKE_USER_COOKIE) ?? '');
  const redirectUri = params.get('redirect_uri');
  const problems = [
    user == null && `no ${FAKE_USER_COOKIE} cookie for a known fake user`,
    params.get('client_id') !== FAKE_CLIENT_ID && 'wrong client_id',
    params.get('response_type') !== 'code' && 'response_type must be code',
    redirectUri == null && 'missing redirect_uri',
    !params.get('state') && 'missing state',
    !params.get('code_challenge') && 'missing code_challenge',
    params.get('code_challenge_method') !== 'S256' &&
      'code_challenge_method must be S256',
  ].filter(Boolean);
  if (user == null || redirectUri == null || problems.length > 0) {
    res.writeHead(400, { 'content-type': 'text/plain' });
    res.end(`Fake YNAB authorize rejected the request: ${problems.join('; ')}`);
    return;
  }

  const back = new URL(redirectUri);
  back.searchParams.set('state', params.get('state') ?? '');
  if (user.flags.denyNext) {
    user.flags.denyNext = false;
    back.searchParams.set('error', 'access_denied');
  } else {
    const code = token('code');
    authCodes.set(code, {
      userKey: user.key,
      redirectUri,
      codeChallenge: params.get('code_challenge') ?? '',
    });
    back.searchParams.set('code', code);
  }
  redirect(res, back.toString());
}

async function exchangeToken(req: IncomingMessage, res: ServerResponse) {
  const params = new URLSearchParams(await readBody(req));
  if (
    params.get('client_id') !== FAKE_CLIENT_ID ||
    params.get('client_secret') !== FAKE_CLIENT_SECRET
  ) {
    send(res, 401, { error: 'invalid_client' });
    return;
  }

  const grantType = params.get('grant_type');
  if (grantType === 'authorization_code') {
    const code = authCodes.get(params.get('code') ?? '');
    authCodes.delete(params.get('code') ?? '');
    const user = code && users.get(code.userKey);
    const verifier = params.get('code_verifier') ?? '';
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    const ok =
      user != null &&
      code != null &&
      params.get('redirect_uri') === code.redirectUri &&
      challenge === code.codeChallenge;
    if (!ok) {
      user?.grants.push({ grantType, ok: false, error: 'invalid_grant' });
      send(res, 400, { error: 'invalid_grant' });
      return;
    }
    user.grants.push({ grantType, ok: true });
    send(res, 200, issueTokens(user));
    return;
  }

  if (grantType === 'refresh_token') {
    const stored = refreshTokens.get(params.get('refresh_token') ?? '');
    const user = stored && users.get(stored.userKey);
    if (stored == null || user == null || stored.spent) {
      user?.grants.push({ grantType, ok: false, error: 'invalid_grant' });
      send(res, 400, { error: 'invalid_grant' });
      return;
    }
    stored.spent = true; // YNAB rotates refresh tokens
    user.grants.push({ grantType, ok: true });
    send(res, 200, issueTokens(user));
    return;
  }

  send(res, 400, { error: 'unsupported_grant_type' });
}

// ---------------------------------------------------------------------------
// API
// ---------------------------------------------------------------------------

function api(req: IncomingMessage, res: ServerResponse, url: URL) {
  const bearer = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
  const access = accessTokens.get(bearer ?? '');
  const user = access && users.get(access.userKey);
  if (
    access == null ||
    user == null ||
    access.revoked ||
    access.expiresAt < Date.now()
  ) {
    apiError(res, 401, 'unauthorized');
    return;
  }

  const lastKnowledge = url.searchParams.get('last_knowledge_of_server');
  user.requests.push({
    path: url.pathname,
    lastKnowledgeOfServer: lastKnowledge == null ? null : Number(lastKnowledge),
  });
  if (user.flags.rateLimited) {
    apiError(res, 429, 'too_many_requests');
    return;
  }

  if (url.pathname === '/v1/plans') {
    send(res, 200, planSummaries(user));
    return;
  }
  const planId = /^\/v1\/plans\/([^/]+)$/.exec(url.pathname)?.[1];
  const plan = planId && user.plans.get(decodeURIComponent(planId));
  if (!plan) {
    apiError(res, 404, 'resource_not_found');
    return;
  }
  send(
    res,
    200,
    planDetail(
      user,
      plan,
      lastKnowledge == null ? null : Number(lastKnowledge),
    ),
  );
}

// ---------------------------------------------------------------------------
// Control API (fixtures only)
// ---------------------------------------------------------------------------

function upsertById<T extends { id: string }>(items: T[], item: T) {
  const index = items.findIndex((existing) => existing.id === item.id);
  if (index === -1) items.push(item);
  else items[index] = item;
}

async function control(req: IncomingMessage, res: ServerResponse, url: URL) {
  const parts = url.pathname.split('/').slice(2).map(decodeURIComponent);
  const body =
    req.method === 'GET' ? {} : JSON.parse((await readBody(req)) || '{}');

  if (req.method === 'POST' && parts.length === 1 && parts[0] === 'users') {
    const user: FakeUser = {
      key: randomUUID(),
      plans: new Map(),
      knowledge: 1,
      flags: {},
      grants: [],
      requests: [],
    };
    users.set(user.key, user);
    send(res, 200, { key: user.key });
    return;
  }

  const user = parts[0] === 'users' ? users.get(parts[1] ?? '') : undefined;
  if (user == null) {
    send(res, 404, { error: 'unknown fake user' });
    return;
  }
  const route = `${req.method} ${parts.slice(2, 3).join('/')}`;
  const bump = () => ++user.knowledge;

  switch (route) {
    case 'POST flags':
      Object.assign(user.flags, body as FakeFlags);
      send(res, 200, user.flags);
      return;
    case 'GET grants':
      send(res, 200, user.grants);
      return;
    case 'GET requests':
      send(res, 200, user.requests);
      return;
    case 'POST revoke':
      for (const stored of refreshTokens.values()) {
        if (stored.userKey === user.key) stored.spent = true;
      }
      for (const stored of accessTokens.values()) {
        if (stored.userKey === user.key) stored.revoked = true;
      }
      send(res, 200, {});
      return;
  }

  // /__control/users/:key/plans/:planId[/accounts|categories/:id]
  if (parts[2] !== 'plans') {
    send(res, 404, { error: `unknown control route ${route}` });
    return;
  }
  const planId = parts[3];
  const kind = parts[4];
  const itemId = parts[5];

  if (req.method === 'PUT' && planId && kind == null) {
    const input = body as PlanInput;
    const knowledge = bump();
    const plan: FakePlan = {
      id: planId,
      name: input.name,
      isoCurrencyCode: input.isoCurrencyCode ?? 'USD',
      accounts: (input.accounts ?? []).map((a) => toFakeAccount(a, knowledge)),
      categories: (input.categories ?? []).map((c) =>
        toFakeCategory(c, knowledge),
      ),
      changedAt: knowledge,
    };
    user.plans.set(planId, plan);
    send(res, 200, plan);
    return;
  }

  const plan = planId ? user.plans.get(planId) : undefined;
  if (plan == null) {
    send(res, 404, { error: `unknown fake plan ${planId}` });
    return;
  }

  if (req.method === 'DELETE' && kind == null) {
    user.plans.delete(plan.id);
    bump();
    send(res, 200, {});
    return;
  }
  if (req.method === 'PATCH' && kind == null) {
    plan.name = (body as { name?: string }).name ?? plan.name;
    plan.changedAt = bump();
    send(res, 200, plan);
    return;
  }

  // PATCH upserts (merging into an existing item), DELETE marks deleted
  if (kind === 'accounts' && itemId) {
    const existing = plan.accounts.find((a) => a.id === itemId);
    const knowledge = bump();
    const account =
      req.method === 'DELETE' && existing
        ? { ...existing, deleted: true, changedAt: knowledge }
        : toFakeAccount({ ...existing, ...body, id: itemId }, knowledge);
    upsertById(plan.accounts, account);
    send(res, 200, account);
    return;
  }
  if (kind === 'categories' && itemId) {
    const existing = plan.categories.find((c) => c.id === itemId);
    const knowledge = bump();
    const category =
      req.method === 'DELETE' && existing
        ? { ...existing, deleted: true, changedAt: knowledge }
        : toFakeCategory({ ...existing, ...body, id: itemId }, knowledge);
    upsertById(plan.categories, category);
    send(res, 200, category);
    return;
  }

  send(res, 404, {
    error: `unknown control route ${req.method} ${url.pathname}`,
  });
}

// ---------------------------------------------------------------------------

export interface FakeYnabServer {
  close(): Promise<void>;
}

export async function startFakeYnab(port: number): Promise<FakeYnabServer> {
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', `http://localhost:${port}`);
    const handle = async () => {
      if (req.method === 'GET' && url.pathname === '/oauth/authorize') {
        authorize(req, res, url);
      } else if (req.method === 'POST' && url.pathname === '/oauth/token') {
        await exchangeToken(req, res);
      } else if (req.method === 'GET' && url.pathname.startsWith('/v1/')) {
        api(req, res, url);
      } else if (url.pathname.startsWith('/__control/')) {
        await control(req, res, url);
      } else {
        send(res, 404, { error: `fake YNAB has no route ${url.pathname}` });
      }
    };
    handle().catch((error: unknown) => {
      console.error('Fake YNAB failed:', error);
      send(res, 500, { error: String(error) });
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, resolve);
  });

  return {
    close: () =>
      new Promise((resolve, reject) => {
        server.closeAllConnections();
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}
