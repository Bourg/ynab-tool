import { createFileRoute, Link, useRouter } from '@tanstack/react-router';
import { createServerFn } from '@tanstack/react-start';
import { useState } from 'react';

import { ynabIntegrationMiddleware } from '~/middleware';
import { findOrRefreshPlans, requestPlansRefresh } from '~/server/ynab/data';
import { toClientError } from '~/server/ynab/errors';
import { errorMessage } from '~/util/errorMessage';

export const Route = createFileRoute('/')({
  beforeLoad: async () => {},
  loader: () => loader(),
  component: Index,
});

const loader = createServerFn()
  .middleware([ynabIntegrationMiddleware])
  .handler(async ({ context: { user, ynabIntegration } }) => {
    try {
      return await findOrRefreshPlans(user.id, ynabIntegration);
    } catch (error) {
      throw toClientError(error, 'Could not load your plans.');
    }
  });

const refreshPlans = createServerFn({ method: 'POST' })
  .middleware([ynabIntegrationMiddleware])
  .handler(async ({ context: { user, ynabIntegration } }) => {
    try {
      await requestPlansRefresh(user.id, ynabIntegration);
    } catch (error) {
      throw toClientError(error, 'Could not refresh your plans.');
    }
  });

function Index() {
  const { plans } = Route.useLoaderData();
  const { invalidate } = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onRefresh = async () => {
    setPending(true);
    setError(null);
    try {
      await refreshPlans();
      await invalidate();
    } catch (e) {
      setError(errorMessage(e, 'Could not refresh your plans.'));
    } finally {
      setPending(false);
    }
  };

  return (
    <main>
      {plans.length === 0 ? (
        <p>No plans found in YNAB.</p>
      ) : (
        <ul>
          {plans.map((plan) => (
            <li key={plan.id}>
              <Link to="/plan/$planId" params={{ planId: plan.id }}>
                {plan.name}
              </Link>
            </li>
          ))}
        </ul>
      )}
      <button type="button" disabled={pending} onClick={onRefresh}>
        {pending ? 'Refreshing…' : 'Refresh plans'}
      </button>
      {error != null && <p role="alert">{error}</p>}
    </main>
  );
}
