import { createFileRoute, Link } from '@tanstack/react-router';
import { createServerFn } from '@tanstack/react-start';

import { ynabIntegrationMiddleware } from '~/middleware';
import { findOrInitializePlans } from '~/server/ynab/data';

export const Route = createFileRoute('/')({
  beforeLoad: async () => {},
  loader: () => loader(),
  component: Index,
});

const loader = createServerFn()
  .middleware([ynabIntegrationMiddleware])
  .handler(async ({ context: { user, ynabIntegration } }) => {
    const plans = await findOrInitializePlans(user.id, ynabIntegration);

    return {
      plans,
    };
  });

function Index() {
  const { plans } = Route.useLoaderData();

  return (
    <main>
      <ul>
        {plans.map((plan) => (
          <li key={plan.id}>
            <Link to="/plan/$planId" params={{ planId: plan.id }}>
              {plan.name}
            </Link>
          </li>
        ))}
      </ul>
    </main>
  );
}
