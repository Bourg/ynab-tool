import { createFileRoute, notFound, useRouter } from '@tanstack/react-router';
import { createServerFn } from '@tanstack/react-start';
import { useState } from 'react';
import { z } from 'zod';

import {
  FILEABLE_ACCOUNT_TYPES,
  filingSchema,
  isActiveCategory,
  isFileableAccount,
} from '~/components/plan/filing';
import type { Filing } from '~/components/plan/filing';
import FilingRegister from '~/components/plan/FilingRegister';
import styles from '~/components/plan/PlanPage.module.css';
import SortingDesk from '~/components/plan/SortingDesk';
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

      const nextCategory = await prisma.category.findFirst({
        where: {
          planId: plan.id,
          hidden: false,
          internal: false,
          assignedToAccountId: null,
          anyAccount: false,
        },
        orderBy: { sequence: 'asc' },
      });

      return { plan, nextCategory };
    } catch (error) {
      throw toClientError(error, 'Could not load this plan.');
    }
  });

const FILE_FAILED =
  "Couldn't file that category. Reload the plan and try again.";

const setCategoryFiling = createServerFn({ method: 'POST' })
  .middleware([authMiddleware])
  .validator(z.object({ categoryId: z.string(), filing: filingSchema }))
  .handler(async ({ context: { user }, data: { categoryId, filing } }) => {
    const accountId = typeof filing === 'object' ? filing.accountId : null;
    let count: number;
    try {
      // One conditional UPDATE: the category must be in a plan the user is
      // associated with, not internal, and the account (if any) must be an
      // fileable account in that same plan.
      ({ count } = await prisma.category.updateMany({
        data: {
          assignedToAccountId: accountId,
          anyAccount: filing === 'anyAccount',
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
                      type: { in: FILEABLE_ACCOUNT_TYPES },
                    },
                  },
                }),
          },
        },
      }));
    } catch (error) {
      throw toClientError(error, FILE_FAILED);
    }
    if (count === 0) {
      throw new PublicError(FILE_FAILED);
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
  const { plan, nextCategory } = Route.useLoaderData();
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

  const file = (categoryId: string, filing: Filing) =>
    run(() => setCategoryFiling({ data: { categoryId, filing } }), FILE_FAILED);

  const accounts = plan.accounts.filter(isFileableAccount);
  const categories = plan.categories.filter(isActiveCategory);

  return (
    <main className={styles.page}>
      <div className={styles.header}>
        <h1>{plan.name}</h1>
        <button
          type="button"
          className="secondary"
          disabled={pending}
          onClick={() =>
            run(
              () => reloadPlan({ data: { planId: plan.id } }),
              'Could not reload this plan from YNAB.',
            )
          }
        >
          Reload plan
        </button>
      </div>
      {error != null && <p role="alert">{error}</p>}
      <SortingDesk
        plan={plan}
        next={nextCategory}
        accounts={accounts}
        categories={categories}
        pending={pending}
        onFile={file}
      />
      <FilingRegister
        plan={plan}
        accounts={accounts}
        categories={categories}
        pending={pending}
        onFile={(categoryId, filing) => void file(categoryId, filing)}
      />
    </main>
  );
}
