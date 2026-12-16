import { createFileRoute, redirect } from '@tanstack/react-router';

import { getAuthenticatedUser } from '~/server/session';
import { beginAuthorization } from '~/server/ynab/oauth';

export const Route = createFileRoute('/ynab/connect')({
  // Handled entirely on the server. A client-side navigation here (e.g. a
  // redirect from a server fn) reloads the page so the GET handler runs.
  beforeLoad: ({ location }) => {
    throw redirect({ href: location.href, reloadDocument: true });
  },
  server: {
    handlers: {
      GET: async () => {
        const user = await getAuthenticatedUser();
        if (user == null) {
          return redirectTo('/login');
        }

        return redirectTo(await beginAuthorization(user.id));
      },
    },
  },
});

function redirectTo(location: string) {
  return new Response(null, { status: 302, headers: { Location: location } });
}
