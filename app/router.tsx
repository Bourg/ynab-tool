import { createRouter as createTanStackRouter } from '@tanstack/react-router';

import DefaultErrorComponent from './components/DefaultErrorComponent';
import NotFound from './components/NotFound';
import { routeTree } from './routeTree.gen';

export function getRouter() {
  return createTanStackRouter({
    routeTree,
    scrollRestoration: true,
    // Defaults apply to every route, so an error or notFound() in a child
    // route renders inside its parent layouts (e.g. keeps the _authed header).
    defaultErrorComponent: DefaultErrorComponent,
    defaultNotFoundComponent: NotFound,
    // Shown only when a navigation takes longer than pendingMs (1s by
    // default), e.g. a first plan sync from YNAB.
    defaultPendingComponent: () => <p>Loading…</p>,
    // defaultPreload is deliberately left off: loaders here sync from the
    // YNAB API (rate-limited to 200 requests/hour) and write to the database,
    // so they shouldn't run on hover.
  });
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof getRouter>;
  }
}
