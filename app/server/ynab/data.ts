import '@tanstack/react-start/server-only';
import { API } from 'ynab';
import type { CategoryBase, PlansApi } from 'ynab';

import type {
  Plan,
  Prisma,
  User,
  YnabIntegration,
} from '~/generated/prisma/client';
import config from '~/server/config';
import { prisma } from '~/server/db';

/** The slice of the YNAB SDK this module uses; tests pass a stub. */
export type YnabPlansApi = Pick<PlansApi, 'getPlans' | 'getPlanById'>;

type Integration = Pick<
  YnabIntegration,
  'userId' | 'accessToken' | 'plansSyncedAt'
>;

/** Refresh the plan list automatically when it's older than this. */
const PLAN_LIST_MAX_AGE_MS = 60 * 60 * 1000;
/**
 * Ignore manual "Refresh plans" clicks this soon after the last refresh, so
 * repeated clicks can't burn through YNAB's 200 requests/hour/token limit.
 */
const PLAN_LIST_MIN_REFRESH_INTERVAL_MS = 30 * 1000;

/**
 * A first full sync of a large plan writes thousands of rows. The writes are
 * batched into a handful of statements, but allow well over Prisma's 5 s
 * default in case the database is slow.
 */
const SYNC_TRANSACTION_OPTIONS = {
  maxWait: 10_000,
  timeout: 60_000,
} as const;

/** YNAB's group for its own categories, e.g. "Inflow: Ready to Assign". */
export const INTERNAL_CATEGORY_GROUP_NAME = 'Internal Master Category';

/** The plan doesn't exist or the user isn't associated with it. */
export class PlanNotFoundError extends Error {
  constructor(planId: string) {
    super(`Plan ${planId} not found for user`);
    this.name = 'PlanNotFoundError';
  }
}

/**
 * A YNAB call or sync failed. `message` is short and safe to show the user;
 * the underlying error is in `cause` (log it, don't send it to the browser).
 */
export class YnabSyncError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'YnabSyncError';
  }
}

function defaultYnabApi(integration: Integration): YnabPlansApi {
  return new API(integration.accessToken, config.ynab.apiUrl).plans;
}

/** Wraps a YNAB SDK call so failures become a short `YnabSyncError`. */
async function callYnab<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (error) {
    // The SDK throws the parsed error body: { error: { id, name, detail } }
    const id = (error as { error?: { id?: unknown } } | null)?.error?.id;
    if (id === '429') {
      throw new YnabSyncError(
        'YNAB rate limit reached. Try again in a few minutes.',
        { cause: error },
      );
    }
    if (id === '401') {
      throw new YnabSyncError(
        'YNAB rejected the connection. Try reconnecting YNAB.',
        { cause: error },
      );
    }
    throw new YnabSyncError('Could not load data from YNAB.', { cause: error });
  }
}

// ---------------------------------------------------------------------------
// Plan list
// ---------------------------------------------------------------------------

export interface FindPlansResult {
  plans: Array<Plan>;
  plansSyncedAt: Date | null;
}

/**
 * Returns the user's plans, refreshing the list from YNAB first when it has
 * never been fetched or is older than an hour. If an automatic refresh fails
 * but there is a cached list, the cached list is returned (and the error is
 * logged); if there's nothing cached the error is thrown.
 */
export async function findOrRefreshPlans(
  userId: User['id'],
  integration: Integration,
  ynab: YnabPlansApi = defaultYnabApi(integration),
  now: Date = new Date(),
): Promise<FindPlansResult> {
  let plansSyncedAt = integration.plansSyncedAt;
  const stale =
    plansSyncedAt == null ||
    now.getTime() - plansSyncedAt.getTime() > PLAN_LIST_MAX_AGE_MS;

  if (stale) {
    try {
      plansSyncedAt = await refreshPlans(userId, integration, ynab, now);
    } catch (error) {
      const cached = await findPlans(userId);
      if (cached.length === 0) {
        throw error;
      }
      console.error('Automatic plan list refresh failed', error);
      return { plans: cached, plansSyncedAt };
    }
  }

  return { plans: await findPlans(userId), plansSyncedAt };
}

/**
 * Refreshes the plan list from YNAB on the user's request, unless it was
 * refreshed in the last 30 seconds. Returns the time of the last refresh.
 */
export async function requestPlansRefresh(
  userId: User['id'],
  integration: Integration,
  ynab: YnabPlansApi = defaultYnabApi(integration),
  now: Date = new Date(),
): Promise<Date> {
  const last = integration.plansSyncedAt;
  if (
    last != null &&
    now.getTime() - last.getTime() < PLAN_LIST_MIN_REFRESH_INTERVAL_MS
  ) {
    return last;
  }
  return refreshPlans(userId, integration, ynab, now);
}

/**
 * Fetches the plan list from YNAB (one request) and makes the user's plan
 * associations match it in one transaction:
 * - upserts each returned plan (name, currency) and associates the user;
 * - removes the user's associations to plans YNAB no longer returns;
 * - deletes those plans entirely (with their accounts and categories) if no
 *   other user is still associated with them, since nobody can reach them.
 * Records the refresh time on the integration.
 */
export async function refreshPlans(
  userId: User['id'],
  integration: Integration,
  ynab: YnabPlansApi = defaultYnabApi(integration),
  now: Date = new Date(),
): Promise<Date> {
  const response = await callYnab(() => ynab.getPlans());
  const ynabPlans = response.data.plans.map((plan) => ({
    id: plan.id,
    name: plan.name,
    isoCurrencyCode: getIsoCurrencyCode(plan),
  }));
  const ynabPlanIds = ynabPlans.map((p) => p.id);

  await prisma.$transaction(async (tx) => {
    await tx.plan.createMany({ data: ynabPlans, skipDuplicates: true });
    for (const plan of ynabPlans) {
      await tx.plan.update({
        where: { id: plan.id },
        data: { name: plan.name, isoCurrencyCode: plan.isoCurrencyCode },
      });
    }

    await tx.userPlanAssociation.createMany({
      data: ynabPlanIds.map((planId) => ({ userId, planId })),
      skipDuplicates: true,
    });

    const removed = await tx.userPlanAssociation.findMany({
      where: { userId, planId: { notIn: ynabPlanIds } },
      select: { planId: true },
    });
    const removedPlanIds = removed.map((r) => r.planId);
    if (removedPlanIds.length > 0) {
      await tx.userPlanAssociation.deleteMany({
        where: { userId, planId: { in: removedPlanIds } },
      });
      await deleteOrphanedPlans(tx, removedPlanIds);
    }

    await tx.ynabIntegration.update({
      where: { userId },
      data: { plansSyncedAt: now },
    });
  }, SYNC_TRANSACTION_OPTIONS);

  return now;
}

/** Deletes those of `planIds` that no user is associated with any more. */
async function deleteOrphanedPlans(
  tx: Prisma.TransactionClient,
  planIds: Array<Plan['id']>,
) {
  const orphans = await tx.plan.findMany({
    where: { id: { in: planIds }, userAssociations: { none: {} } },
    select: { id: true },
  });
  const orphanIds = orphans.map((p) => p.id);
  if (orphanIds.length === 0) {
    return;
  }
  // Categories reference accounts, so they go first
  await tx.category.deleteMany({ where: { planId: { in: orphanIds } } });
  await tx.account.deleteMany({ where: { planId: { in: orphanIds } } });
  await tx.plan.deleteMany({ where: { id: { in: orphanIds } } });
}

function findPlans(userId: User['id']) {
  return prisma.plan.findMany({
    where: { userAssociations: { some: { userId } } },
    orderBy: { name: 'asc' },
  });
}

// ---------------------------------------------------------------------------
// Plan details
// ---------------------------------------------------------------------------

/** True if the user is associated with the plan. Makes no YNAB calls. */
export async function isPlanAssociated(
  userId: User['id'],
  planId: Plan['id'],
): Promise<boolean> {
  const association = await prisma.userPlanAssociation.findUnique({
    where: { userId_planId: { userId, planId } },
    select: { planId: true },
  });
  return association != null;
}

function findPlanWithDetails(userId: User['id'], planId: Plan['id']) {
  return prisma.plan.findUnique({
    where: { id: planId, userAssociations: { some: { userId } } },
    include: {
      accounts: { orderBy: { sequence: 'asc' } },
      categories: { orderBy: { sequence: 'asc' } },
    },
  });
}

/**
 * Returns the plan with its accounts and categories, doing a full sync from
 * YNAB first if its details have never been fetched. Throws
 * `PlanNotFoundError` (before calling YNAB) if the user isn't associated with
 * the plan.
 */
export async function findOrInitializePlan(
  userId: User['id'],
  planId: Plan['id'],
  integration: Integration,
  ynab: YnabPlansApi = defaultYnabApi(integration),
) {
  const plan = await findPlanWithDetails(userId, planId);
  if (plan == null) {
    throw new PlanNotFoundError(planId);
  }
  if (plan.serverKnowledge != null) {
    return plan;
  }

  await updatePlan(userId, planId, integration, ynab);

  const loaded = await findPlanWithDetails(userId, planId);
  if (loaded == null) {
    throw new PlanNotFoundError(planId);
  }
  if (loaded.serverKnowledge == null) {
    throw new YnabSyncError('Plan failed to load.');
  }
  return loaded;
}

/**
 * Syncs a plan from YNAB: a delta since the stored `serverKnowledge`, or a
 * full fetch if there is none. Throws `PlanNotFoundError` (before calling
 * YNAB) if the user isn't associated with the plan.
 *
 * All writes happen in one transaction, batched into a few statements so a
 * first sync of a plan with thousands of categories stays well within the
 * transaction timeout. Deleted categories and deleted or closed accounts are
 * removed (assignments to a removed account are cleared by the foreign key).
 */
export async function updatePlan(
  userId: User['id'],
  planId: Plan['id'],
  integration: Integration,
  ynab: YnabPlansApi = defaultYnabApi(integration),
) {
  // Read the cursor from the database rather than trusting the client's copy
  const existing = await prisma.plan.findUnique({
    where: { id: planId, userAssociations: { some: { userId } } },
    select: { serverKnowledge: true },
  });
  if (existing == null) {
    throw new PlanNotFoundError(planId);
  }
  const lastKnowledge = existing.serverKnowledge;

  const response = await callYnab(() =>
    ynab.getPlanById(planId, lastKnowledge ?? undefined),
  );
  const plan = response.data.plan;
  if (plan.id !== planId) {
    throw new YnabSyncError('Could not load data from YNAB.', {
      cause: new Error(`YNAB returned plan ${plan.id} for ${planId}`),
    });
  }

  const [updatedAccounts, deletedAccountIds] = splitDeletions(
    plan.accounts,
    (a) => a.deleted || a.closed,
  );
  const [updatedCategories, deletedCategoryIds] = splitDeletions(
    plan.categories,
    (c) => c.deleted,
  );

  await prisma.$transaction(async (tx) => {
    // Lock the plan row so concurrent syncs of one plan run one at a time,
    // then make sure nobody else synced past our cursor in the meantime (a
    // stale delta must not overwrite newer data or move the cursor back).
    const [locked] = await tx.$queryRaw<
      Array<{ serverKnowledge: number | null }>
    >`SELECT "serverKnowledge" FROM "Plan" WHERE "id" = ${planId} FOR UPDATE`;
    if (locked == null) {
      throw new PlanNotFoundError(planId);
    }
    if (
      locked.serverKnowledge != null &&
      locked.serverKnowledge >= response.data.server_knowledge
    ) {
      return;
    }

    await tx.plan.update({
      where: { id: planId },
      data: {
        name: plan.name,
        isoCurrencyCode: getIsoCurrencyCode(plan),
        serverKnowledge: response.data.server_knowledge,
      },
    });

    if (deletedCategoryIds.length > 0) {
      await tx.category.deleteMany({
        where: { planId, id: { in: deletedCategoryIds } },
      });
    }
    if (deletedAccountIds.length > 0) {
      await tx.account.deleteMany({
        where: { planId, id: { in: deletedAccountIds } },
      });
    }

    // One INSERT ... ON CONFLICT per table. New rows get their `sequence`
    // from the column default in YNAB's order (WITH ORDINALITY + ORDER BY);
    // existing rows keep theirs, like the previous per-row upserts did.
    if (updatedAccounts.length > 0) {
      await tx.$executeRaw`
        INSERT INTO "Account" ("id", "planId", "name", "balance", "type", "updatedAt")
        SELECT t."id", ${planId}, t."name", t."balance", t."type", now()
        FROM unnest(
          ${updatedAccounts.map((a) => a.id)}::text[],
          ${updatedAccounts.map((a) => a.name)}::text[],
          ${updatedAccounts.map((a) => String(a.balance))}::bigint[],
          ${updatedAccounts.map((a) => a.type)}::text[]
        ) WITH ORDINALITY AS t("id", "name", "balance", "type", "ord")
        ORDER BY t."ord"
        ON CONFLICT ("id") DO UPDATE SET
          "name" = EXCLUDED."name",
          "balance" = EXCLUDED."balance",
          "type" = EXCLUDED."type",
          "updatedAt" = EXCLUDED."updatedAt"
        WHERE "Account"."planId" = EXCLUDED."planId"`;
    }

    if (updatedCategories.length > 0) {
      await tx.$executeRaw`
        INSERT INTO "Category" ("id", "planId", "name", "balance", "hidden", "internal", "updatedAt")
        SELECT t."id", ${planId}, t."name", t."balance", t."hidden", t."internal", now()
        FROM unnest(
          ${updatedCategories.map((c) => c.id)}::text[],
          ${updatedCategories.map((c) => c.name)}::text[],
          ${updatedCategories.map((c) => String(c.balance))}::bigint[],
          ${updatedCategories.map((c) => c.hidden)}::boolean[],
          ${updatedCategories.map(isInternalCategory)}::boolean[]
        ) WITH ORDINALITY AS t("id", "name", "balance", "hidden", "internal", "ord")
        ORDER BY t."ord"
        ON CONFLICT ("id") DO UPDATE SET
          "name" = EXCLUDED."name",
          "balance" = EXCLUDED."balance",
          "hidden" = EXCLUDED."hidden",
          "internal" = EXCLUDED."internal",
          "updatedAt" = EXCLUDED."updatedAt"
        WHERE "Category"."planId" = EXCLUDED."planId"`;
    }
  }, SYNC_TRANSACTION_OPTIONS);
}

export function isInternalCategory(
  category: Pick<CategoryBase, 'internal' | 'category_group_name'>,
): boolean {
  return (
    category.internal === true ||
    category.category_group_name === INTERNAL_CATEGORY_GROUP_NAME
  );
}

function splitDeletions<T extends { id: string }>(
  ts: T[] | null | undefined,
  isDeleted: (t: T) => boolean | null | undefined,
): [T[], T['id'][]] {
  const notDeleted: T[] = [];
  const deletedIds: T['id'][] = [];

  for (const t of ts ?? []) {
    if (isDeleted(t)) {
      deletedIds.push(t.id);
    } else {
      notDeleted.push(t);
    }
  }

  return [notDeleted, deletedIds];
}

function getIsoCurrencyCode(plan: {
  name: string;
  currency_format?: { iso_code: string } | null;
}): string {
  if (plan.currency_format == null) {
    throw new YnabSyncError('A YNAB plan has no currency format.', {
      cause: new Error(`YNAB plan "${plan.name}" has no currency format`),
    });
  }
  return plan.currency_format.iso_code;
}
