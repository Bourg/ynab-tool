import { createFileRoute, notFound, useRouter } from '@tanstack/react-router';
import { createServerFn } from '@tanstack/react-start';
import { useState } from 'react';
import { z } from 'zod';

import type { Account, Category, Plan } from '~/generated/prisma/client';
import { useCurrency } from '~/hooks/useCurrency';
import { authMiddleware, ynabIntegrationMiddleware } from '~/middleware';
import { prisma } from '~/server/db';
import {
  findOrInitializePlan,
  isPlanAssociated,
  updatePlan,
} from '~/server/ynab/data';
import { toClientError } from '~/server/ynab/errors';
import { errorMessage } from '~/util/errorMessage';
import { PublicError } from '~/util/errors';

const ASSIGNABLE_ACCOUNT_TYPES = ['checking', 'savings'];

function isAssignableAccountType(accountType: string) {
  return ASSIGNABLE_ACCOUNT_TYPES.includes(accountType);
}

/** Hidden and YNAB-internal categories are never assigned or totaled. */
function isActiveCategory(category: Pick<Category, 'hidden' | 'internal'>) {
  return !category.hidden && !category.internal;
}

const loader = createServerFn()
  .middleware([ynabIntegrationMiddleware])
  .validator(z.object({ planId: z.string() }))
  .handler(async ({ context: { user, ynabIntegration }, data: { planId } }) => {
    // Checked before anything can call YNAB
    if (!(await isPlanAssociated(user.id, planId))) {
      throw notFound();
    }

    try {
      const plan = await findOrInitializePlan(user.id, planId, ynabIntegration);

      const nextCategoryToAssign = await prisma.category.findFirst({
        where: {
          planId: plan.id,
          hidden: false,
          internal: false,
          assignedToAccountId: null,
          anyAccount: false,
        },
        orderBy: { sequence: 'asc' },
      });

      return { plan, nextCategoryToAssign };
    } catch (error) {
      throw toClientError(error, 'Could not load this plan.');
    }
  });

const ASSIGN_FAILED = 'Could not assign that category. Reload and try again.';

const assignCategoryToAccount = createServerFn({ method: 'POST' })
  .middleware([authMiddleware])
  .validator(
    z.object({ accountId: z.string().nullable(), categoryId: z.string() }),
  )
  .handler(async ({ context: { user }, data: { accountId, categoryId } }) => {
    let count: number;
    try {
      // One conditional UPDATE: the category must be in a plan the user is
      // associated with, not internal, and the account (if any) must be an
      // assignable account in that same plan.
      ({ count } = await prisma.category.updateMany({
        data: {
          assignedToAccountId: accountId,
          anyAccount: accountId == null,
        },
        where: {
          id: categoryId,
          internal: false,
          plan: {
            userAssociations: { some: { userId: user.id } },
            ...(accountId == null
              ? {}
              : {
                  accounts: {
                    some: {
                      id: accountId,
                      type: { in: ASSIGNABLE_ACCOUNT_TYPES },
                    },
                  },
                }),
          },
        },
      }));
    } catch (error) {
      throw toClientError(error, ASSIGN_FAILED);
    }
    if (count === 0) {
      throw new PublicError(ASSIGN_FAILED);
    }
  });

const reloadPlan = createServerFn({ method: 'POST' })
  .middleware([ynabIntegrationMiddleware])
  .validator(z.object({ planId: z.string() }))
  .handler(async ({ context: { user, ynabIntegration }, data: { planId } }) => {
    // Checked before anything can call YNAB
    if (!(await isPlanAssociated(user.id, planId))) {
      throw new PublicError('Plan not found.');
    }
    try {
      await updatePlan(user.id, planId, ynabIntegration);
    } catch (error) {
      throw toClientError(error, 'Could not reload this plan from YNAB.');
    }
  });

export const Route = createFileRoute('/_authed/plan/$planId')({
  component: RouteComponent,
  loader: ({ params }) => loader({ data: params }),
});

function RouteComponent() {
  const { invalidate } = useRouter();
  const { plan, nextCategoryToAssign } = Route.useLoaderData();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (action: () => Promise<unknown>, fallback: string) => {
    setPending(true);
    setError(null);
    try {
      await action();
      await invalidate();
    } catch (e) {
      setError(errorMessage(e, fallback));
    } finally {
      setPending(false);
    }
  };

  const assignNext = (categoryId: string, accountId: string | null) =>
    run(
      () => assignCategoryToAccount({ data: { categoryId, accountId } }),
      ASSIGN_FAILED,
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
              <button
                key={account.id}
                type="button"
                disabled={pending}
                onClick={() => assignNext(nextCategoryToAssign.id, account.id)}
              >
                {account.name}
              </button>
            ))}
          <button
            type="button"
            disabled={pending}
            onClick={() => assignNext(nextCategoryToAssign.id, null)}
          >
            Any account
          </button>
        </>
      )}
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          run(
            () => reloadPlan({ data: { planId: plan.id } }),
            'Could not reload this plan from YNAB.',
          )
        }
      >
        {pending ? 'Working…' : 'Reload Plan'}
      </button>
      {error != null && <p role="alert">{error}</p>}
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

  // bigint milliunits throughout; only converted for display
  const minimumWorkingBalancesByAccount = new Map<string, bigint>(
    levelingAccounts.map((a) => [a.id, 0n]),
  );

  for (const c of categories) {
    if (!isActiveCategory(c) || c.assignedToAccountId == null) {
      continue;
    }
    const total = minimumWorkingBalancesByAccount.get(c.assignedToAccountId);
    if (total != null) {
      minimumWorkingBalancesByAccount.set(
        c.assignedToAccountId,
        total + c.balance,
      );
    }
  }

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
        {levelingAccounts.map((a) => {
          const minBal = minimumWorkingBalancesByAccount.get(a.id) ?? 0n;
          const deficitFromMinBal = minBal - a.balance;

          return (
            <tr key={a.id}>
              <td>{a.name}</td>
              <td>{currency(a.balance)}</td>
              <td>{currency(minBal)}</td>
              <td>
                {deficitFromMinBal > 0n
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
