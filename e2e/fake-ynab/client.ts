import { randomUUID } from 'node:crypto';

import { FAKE_YNAB_URL } from '../support/env';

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

async function call<T>(
  method: string,
  path: string,
  body?: unknown,
): Promise<T> {
  const res = await fetch(`${FAKE_YNAB_URL}/__control${path}`, {
    method,
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    throw new Error(
      `Fake YNAB ${method} ${path}: ${res.status} ${await res.text()}`,
    );
  }
  return (await res.json()) as T;
}

/** One test's YNAB account in the fake: its plans, flags and request log. */
export class FakeYnabUser {
  private constructor(readonly key: string) {}

  static async create(): Promise<FakeYnabUser> {
    const { key } = await call<{ key: string }>('POST', '/users');
    return new FakeYnabUser(key);
  }

  private path(rest = '') {
    return `/users/${encodeURIComponent(this.key)}${rest}`;
  }

  /** Creates (or replaces) a plan. IDs are generated when not given. */
  async putPlan(input: PlanInput): Promise<FakePlan> {
    const id = input.id ?? randomUUID();
    return await call('PUT', this.path(`/plans/${id}`), input);
  }

  async renamePlan(planId: string, name: string): Promise<FakePlan> {
    return await call('PATCH', this.path(`/plans/${planId}`), { name });
  }

  /** Removes a plan from the user's YNAB plan list. */
  async removePlan(planId: string): Promise<void> {
    await call('DELETE', this.path(`/plans/${planId}`));
  }

  /** Adds an account, or changes fields of an existing one. */
  async upsertAccount(
    planId: string,
    account: Partial<AccountInput> & { id: string },
  ): Promise<FakeAccount> {
    return await call(
      'PATCH',
      this.path(`/plans/${planId}/accounts/${account.id}`),
      account,
    );
  }

  async deleteAccount(planId: string, accountId: string): Promise<FakeAccount> {
    return await call(
      'DELETE',
      this.path(`/plans/${planId}/accounts/${accountId}`),
    );
  }

  /** Adds a category, or changes fields of an existing one. */
  async upsertCategory(
    planId: string,
    category: Partial<CategoryInput> & { id: string },
  ): Promise<FakeCategory> {
    return await call(
      'PATCH',
      this.path(`/plans/${planId}/categories/${category.id}`),
      category,
    );
  }

  async deleteCategory(
    planId: string,
    categoryId: string,
  ): Promise<FakeCategory> {
    return await call(
      'DELETE',
      this.path(`/plans/${planId}/categories/${categoryId}`),
    );
  }

  async setFlags(flags: FakeFlags): Promise<void> {
    await call('POST', this.path('/flags'), flags);
  }

  /** Revokes every token issued so far, as if the user disconnected the app in YNAB. */
  async revokeTokens(): Promise<void> {
    await call('POST', this.path('/revoke'), {});
  }

  /** Token endpoint calls, in order. */
  async grants(): Promise<Grant[]> {
    return await call('GET', this.path('/grants'));
  }

  /** API calls that got past authentication, in order. */
  async requests(): Promise<ApiRequest[]> {
    return await call('GET', this.path('/requests'));
  }
}
