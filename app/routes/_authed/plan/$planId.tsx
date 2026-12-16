import { createFileRoute, useRouter } from '@tanstack/react-router';
import { createServerFn } from '@tanstack/react-start';
import { useCallback } from 'react';
import { z } from 'zod';

import type { Account, Category, Plan } from '~/generated/prisma/client';
import { useCurrency } from '~/hooks/useCurrency';
import { authMiddleware, ynabIntegrationMiddleware } from '~/middleware';
import { prisma } from '~/server/db';
import { findOrInitializePlan, updatePlan } from '~/server/ynab/data';

const loader = createServerFn()
  .middleware([ynabIntegrationMiddleware])
  .validator(z.object({ planId: z.string() }))
  .handler(async ({ context: { user, ynabIntegration }, data: { planId } }) => {
    // Only returns plans the user is associated with
    const plan = await findOrInitializePlan(user.id, planId, ynabIntegration);

    const nextCategoryToAssign = await prisma.category.findFirst({
      where: {
        planId: plan.id,
        assignedToAccount: null,
        anyAccount: false,
      },
      orderBy: { sequence: 'asc' },
    });

    return { plan, nextCategoryToAssign };
  });

const assignCategoryToAccount = createServerFn({ method: 'POST' })
  .middleware([authMiddleware])
  .validator(
    z.object({ accountId: z.string().nullable(), categoryId: z.string() }),
  )
  .handler(async ({ context: { user }, data: { accountId, categoryId } }) => {
    await prisma.category.update({
      data: {
        assignedToAccountId: accountId,
        anyAccount: accountId == null,
      },
      where: {
        id: categoryId,
        plan: {
          userAssociations: {
            some: {
              userId: user.id,
            },
          },
        },
      },
    });
  });

const reloadPlan = createServerFn({ method: 'POST' })
  .middleware([ynabIntegrationMiddleware])
  .validator(
    z.object({ planId: z.string(), serverKnowledge: z.number().nullable() }),
  )
  .handler(
    async ({
      context: { user, ynabIntegration },
      data: { planId, serverKnowledge },
    }) => {
      await updatePlan(user.id, planId, ynabIntegration, serverKnowledge);
    },
  );

export const Route = createFileRoute('/_authed/plan/$planId')({
  component: RouteComponent,
  loader: ({ params }) => loader({ data: params }),
});

function RouteComponent() {
  const { invalidate } = useRouter();
  const { plan, nextCategoryToAssign } = Route.useLoaderData();

  const assignNext = useCallback(
    (accountId: string | null) =>
      assignCategoryToAccount({
        data: {
          categoryId: nextCategoryToAssign?.id ?? '', // TODO refactor this into two components
          accountId,
        },
      }).then(() => invalidate()),
    [invalidate, nextCategoryToAssign],
  );

  return (
    <main>
      <h1>{plan.name}</h1>
      {nextCategoryToAssign == null ? (
        <BalancingResults
          plan={plan}
          accounts={plan.accounts}
          categories={plan.categories}
        />
      ) : (
        <>
          <p>
            <em>Next category to assign:</em> {nextCategoryToAssign.name}
          </p>
          {plan.accounts
            .filter((a) => isAssignableAccountType(a.type))
            .map((account) => (
              <button onClick={() => assignNext(account.id)}>
                {account.name}
              </button>
            ))}
          <button onClick={() => assignNext(null)}>Any account</button>
        </>
      )}
      <button
        onClick={() =>
          reloadPlan({
            data: {
              planId: plan.id,
              serverKnowledge: plan.serverKnowledge,
            },
          }).then(() => invalidate())
        }
      >
        Reload Plan
      </button>
    </main>
  );
}

function BalancingResults({
  plan,
  accounts,
  categories,
}: {
  plan: Plan;
  accounts: Account[];
  categories: Category[];
}) {
  const currency = useCurrency(plan.isoCurrencyCode);

  const levelingAccounts = accounts.filter((a) =>
    isAssignableAccountType(a.type),
  );

  const minimumWorkingBalancesByAccount = Object.fromEntries(
    levelingAccounts.map((d) => [d.id, 0] as [string, number]),
  );

  categories.forEach((c) => {
    if (c.assignedToAccountId != null) {
      minimumWorkingBalancesByAccount[c.assignedToAccountId] += c.balance;
    }
  });

  return (
    <table>
      <thead>
        <tr>
          <td>Account</td>
          <td>Actual Balance</td>
          <td>Minimum Working Balance</td>
          <td>Deficit from Minimum Working Balance</td>
        </tr>
      </thead>
      <tbody>
        {levelingAccounts.map((d) => {
          const minBal = minimumWorkingBalancesByAccount[d.id];
          const deficitFromMinBal = minBal - d.balance;

          return (
            <tr key={d.id}>
              <td>{d.name}</td>
              <td>{currency(d.balance)}</td>
              <td>{currency(minBal)}</td>
              <td>
                {deficitFromMinBal > 0
                  ? `Deficit of ${currency(deficitFromMinBal)}`
                  : `Surplus of ${currency(-deficitFromMinBal)}`}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function isAssignableAccountType(accountType: string) {
  return accountType === 'savings' || accountType === 'checking';
}
