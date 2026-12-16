/**
 * Filing: which account holds each category's money. Shared by the plan
 * route's server functions and the plan components, so it must stay safe to
 * bundle for the browser (no server imports).
 *
 * The UI calls this "filing" rather than "assigning": in YNAB, "assign" means
 * giving money to categories ("Ready to Assign").
 */
import { z } from 'zod';

import type { Account, Category } from '~/generated/prisma/client';

/** Only these accounts can hold category money. */
export const FILEABLE_ACCOUNT_TYPES = ['checking', 'savings'];

export function isFileableAccount(account: Pick<Account, 'type'>) {
  return FILEABLE_ACCOUNT_TYPES.includes(account.type);
}

/** Hidden and YNAB-internal categories are never filed or totaled. */
export function isActiveCategory(
  category: Pick<Category, 'hidden' | 'internal'>,
) {
  return !category.hidden && !category.internal;
}

/** Where a category's money is held, or 'unfiled' to clear it. */
export const filingSchema = z.union([
  z.object({ accountId: z.string() }),
  z.literal('anyAccount'),
  z.literal('unfiled'),
]);
export type Filing = z.infer<typeof filingSchema>;

export const UNFILED = 'unfiled';
export const ANY_ACCOUNT = 'anyAccount';

type Fileable = Pick<Category, 'assignedToAccountId' | 'anyAccount'>;

/** A string naming where a category is filed: an account ID, ANY_ACCOUNT or UNFILED. */
export function filingKey(category: Fileable): string {
  if (category.assignedToAccountId != null) return category.assignedToAccountId;
  return category.anyAccount ? ANY_ACCOUNT : UNFILED;
}

export function filingFromKey(key: string): Filing {
  if (key === UNFILED || key === ANY_ACCOUNT) return key;
  return { accountId: key };
}

export interface SlotTotals {
  count: number;
  /** Milliunits */
  total: bigint;
}

/** How many active categories are filed under each key, and their balances. */
export function slotTotals(
  categories: Array<Fileable & Pick<Category, 'balance'>>,
): Map<string, SlotTotals> {
  const totals = new Map<string, SlotTotals>();
  for (const category of categories) {
    const key = filingKey(category);
    const slot = totals.get(key) ?? { count: 0, total: 0n };
    slot.count += 1;
    slot.total += category.balance;
    totals.set(key, slot);
  }
  return totals;
}
