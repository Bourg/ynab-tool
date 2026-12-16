import '@tanstack/react-start/server-only';
import { API } from 'ynab';

import type { Plan, User, YnabIntegration } from '~/generated/prisma/client';
import { prisma } from '~/server/db';

export async function findOrInitializePlans(
  userId: User['id'],
  integration: YnabIntegration,
): Promise<Array<Plan>> {
  const plans = await findPlans(userId);
  if (plans.length > 0) {
    return plans;
  }

  await updatePlans(userId, integration);
  return findPlans(userId);
}

export async function findOrInitializePlan(
  userId: User['id'],
  planId: Plan['id'],
  integration: YnabIntegration,
) {
  return findOrInitializePlanInternal(userId, planId, integration, true);
}

async function findOrInitializePlanInternal(
  userId: User['id'],
  planId: Plan['id'],
  integration: YnabIntegration,
  attemptLoad: boolean,
) {
  const plan = await prisma.plan.findUnique({
    where: {
      id: planId,
      userAssociations: {
        some: { userId },
      },
    },
    include: {
      accounts: {
        orderBy: { sequence: 'asc' },
      },
      categories: {
        orderBy: { sequence: 'asc' },
      },
    },
  });

  if (plan != null && plan.serverKnowledge != null) {
    return plan;
  }

  if (!attemptLoad) {
    throw new Error('Plan failed to load');
  }

  await updatePlan(userId, planId, integration);

  return findOrInitializePlanInternal(userId, planId, integration, false);
}

export async function updatePlan(
  userId: User['id'],
  planId: Plan['id'],
  integration: YnabIntegration,
  serverKnowledge?: Plan['serverKnowledge'],
) {
  const planResponse = await new API(integration.accessToken).plans.getPlanById(
    planId,
    serverKnowledge ?? undefined,
  );

  const plan = planResponse.data.plan;

  const [updatedAccounts, deletedAccountIds] = splitDeletions(
    plan.accounts,
    (a) => a.deleted || a.closed,
  );
  const [updatedCategories, deletedCategoryIds] = splitDeletions(
    plan.categories,
    (c) => c.deleted,
  );

  await prisma.$transaction(async (tx) => {
    const planPayload = {
      name: plan.name,
      isoCurrencyCode: getIsoCurrencyCode(plan),
      serverKnowledge: planResponse.data.server_knowledge,
      userAssociations: {
        connect: {
          userId_planId: { userId, planId },
        },
      },
    } as const;

    const upsertPlan = tx.plan.upsert({
      create: {
        ...planPayload,
        id: planId,
      },
      update: planPayload,
      where: {
        id: planId,
      },
    });

    const deleteAccounts = tx.account.deleteMany({
      where: {
        id: { in: deletedAccountIds },
      },
    });
    const deleteCategories = tx.category.deleteMany({
      where: {
        id: { in: deletedCategoryIds },
      },
    });

    const updateAccounts = Promise.all(
      updatedAccounts.map((account) =>
        tx.account.upsert({
          update: {
            name: account.name,
            balance: account.balance,
            type: account.type,
          },
          create: {
            id: account.id,
            planId: plan.id,
            name: account.name,
            balance: account.balance,
            type: account.type,
          },
          where: {
            id: account.id,
          },
        }),
      ),
    );

    const updateCategories = Promise.all(
      updatedCategories.map((category) =>
        tx.category.upsert({
          update: {
            name: category.name,
            balance: category.balance,
            hidden: category.hidden,
          },
          create: {
            id: category.id,
            planId: plan.id,
            name: category.name,
            balance: category.balance,
            hidden: category.hidden,
          },
          where: {
            id: category.id,
          },
        }),
      ),
    );

    await Promise.all([
      upsertPlan,
      deleteAccounts,
      deleteCategories,
      updateAccounts,
      updateCategories,
    ]);
  });
}

function findPlans(userId: User['id']) {
  return prisma.plan.findMany({
    where: {
      userAssociations: {
        some: {
          userId,
        },
      },
    },
    orderBy: {
      name: 'asc',
    },
  });
}

async function updatePlans(userId: User['id'], integration: YnabIntegration) {
  const plansResponse = await new API(integration.accessToken).plans.getPlans();

  await prisma.$transaction((tx) =>
    Promise.all(
      plansResponse.data.plans.map((plan) => {
        const payload = {
          id: plan.id,
          name: plan.name,
          isoCurrencyCode: getIsoCurrencyCode(plan),
          userAssociations: {
            connectOrCreate: {
              create: { userId },
              where: { userId_planId: { userId, planId: plan.id } },
            },
          },
        } as const;

        return tx.plan.upsert({
          create: payload,
          update: payload,
          where: {
            id: plan.id,
          },
        });
      }),
    ),
  );
}

function splitDeletions<T extends { id: any }>(
  ts: T[] | null | undefined,
  splitter: (deletable: T) => boolean | null | undefined,
): [T[], T['id'][]] {
  const notDeleted: T[] = [];
  const deletedIds: T['id'][] = [];

  if (Array.isArray(ts)) {
    ts.forEach((t) => {
      if (splitter(t)) {
        deletedIds.push(t.id);
      } else {
        notDeleted.push(t);
      }
    });
  }

  return [notDeleted, deletedIds];
}

function getIsoCurrencyCode(plan: {
  name: string;
  currency_format?: { iso_code: string } | null;
}): string {
  if (plan.currency_format == null) {
    throw new Error(`YNAB plan "${plan.name}" has no currency format`);
  }
  return plan.currency_format.iso_code;
}
