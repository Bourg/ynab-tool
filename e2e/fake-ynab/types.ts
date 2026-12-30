import type { AccountType } from 'ynab';

/** What a test can say about an account; anything left out gets a default. */
export interface AccountInput {
  id?: string;
  name: string;
  type?: AccountType;
  /** Milliunits */
  balance?: number;
  closed?: boolean;
}

/** What a test can say about a category; anything left out gets a default. */
export interface CategoryInput {
  id?: string;
  name: string;
  /** Milliunits */
  balance?: number;
  hidden?: boolean;
  internal?: boolean;
  groupName?: string;
}

export interface PlanInput {
  id?: string;
  name: string;
  isoCurrencyCode?: string;
  accounts?: AccountInput[];
  categories?: CategoryInput[];
}

export interface FakeAccount extends Required<AccountInput> {
  deleted: boolean;
  /** server_knowledge when this last changed */
  changedAt: number;
}

export interface FakeCategory extends Required<CategoryInput> {
  deleted: boolean;
  changedAt: number;
}

export interface FakePlan {
  id: string;
  name: string;
  isoCurrencyCode: string;
  accounts: FakeAccount[];
  categories: FakeCategory[];
  changedAt: number;
}

/** Switches a test can flip to make the fake misbehave. */
export interface FakeFlags {
  /** Refuse the next authorization (error=access_denied). */
  denyNext?: boolean;
  /** Answer every API call with 429. */
  rateLimited?: boolean;
  /** expires_in for tokens issued from now on, in seconds. */
  tokenLifetimeSeconds?: number;
}

export interface Grant {
  grantType: 'authorization_code' | 'refresh_token';
  ok: boolean;
  error?: string;
}

export interface ApiRequest {
  path: string;
  lastKnowledgeOfServer: number | null;
}
