import { createFileRoute } from '@tanstack/react-router';
import { z } from 'zod';

import NarrowPage from '~/components/NarrowPage';
import { getAuthenticatedUser } from '~/server/session';
import { YnabTokenError, exchangeAuthorizationCode } from '~/server/ynab/auth';
import { saveIntegration } from '~/server/ynab/integration';
import { completeAuthorization } from '~/server/ynab/oauth';

const failureReasons = ['denied', 'invalid_state', 'exchange_failed'] as const;
type FailureReason = (typeof failureReasons)[number];

const searchSchema = z.object({
  failed: z.enum(failureReasons).optional().catch(undefined),
});

export const Route = createFileRoute('/ynab/redirect')({
  validateSearch: searchSchema,
  server: {
    handlers: {
      // YNAB sends the browser here with ?code=...&state=... (or ?error=...).
      // On failure we redirect back here with ?failed=<reason>, which falls
      // through to the component below to explain what happened.
      GET: async ({ request, next }) => {
        const params = new URL(request.url).searchParams;
        if (params.has('failed')) {
          return next();
        }

        const user = await getAuthenticatedUser();
        if (user == null) {
          return redirectTo('/login');
        }

        const authorization = await completeAuthorization({
          userId: user.id,
          state: params.get('state'),
        });

        const error = params.get('error');
        if (error != null) {
          return fail(error === 'access_denied' ? 'denied' : 'exchange_failed');
        }

        const code = params.get('code');
        if (authorization == null || !code) {
          return fail('invalid_state');
        }

        try {
          const tokens = await exchangeAuthorizationCode({
            code,
            codeVerifier: authorization.codeVerifier,
          });
          await saveIntegration(user.id, tokens);
        } catch (exchangeError) {
          console.error(
            'YNAB authorization code exchange failed:',
            exchangeError instanceof YnabTokenError
              ? exchangeError.message
              : exchangeError,
          );
          return fail('exchange_failed');
        }

        return redirectTo('/');
      },
    },
  },
  component: ConnectFailed,
});

function redirectTo(location: string) {
  return new Response(null, { status: 302, headers: { Location: location } });
}

function fail(reason: FailureReason) {
  return redirectTo(`/ynab/redirect?failed=${reason}`);
}

const failureMessages: Record<FailureReason, string> = {
  denied: 'YNAB access was not granted.',
  invalid_state:
    'This YNAB connection attempt expired or was not started from this browser.',
  exchange_failed: 'YNAB could not complete the connection.',
};

function ConnectFailed() {
  const { failed } = Route.useSearch();

  return (
    <NarrowPage>
      <h1>Couldn&apos;t connect to YNAB</h1>
      <p>{failureMessages[failed ?? 'invalid_state']}</p>
      <p>
        {/* Plain anchor: /ynab/connect is a server route */}
        <a href="/ynab/connect">Try again</a>
      </p>
    </NarrowPage>
  );
}
