import { createFileRoute, Outlet } from '@tanstack/react-router';
import { createServerFn } from '@tanstack/react-start';

import AppHeader from '~/components/AppHeader';
import styles from '~/components/AppPage.module.css';
import { authMiddleware } from '~/middleware';

// Redirects to /login (via authMiddleware) when there is no valid session.
// Returns only what the UI needs: never the password hash, salt or YNAB tokens.
const getCurrentUser = createServerFn()
  .middleware([authMiddleware])
  .handler(({ context: { user } }) => ({
    id: user.id,
    username: user.username,
  }));

// Pathless layout: every route under app/routes/_authed/ requires a logged-in
// user, available to children via Route.useRouteContext() as `{ user }`.
// beforeLoad runs on every navigation (one RPC + one user lookup by id); it is
// not rerun on hydration, since Start transports the SSR result. Child server
// functions keep their own auth middleware: this guard only covers rendering,
// not direct calls to server functions.
export const Route = createFileRoute('/_authed')({
  beforeLoad: async () => ({ user: await getCurrentUser() }),
  component: AuthedLayout,
});

function AuthedLayout() {
  const { user } = Route.useRouteContext();

  return (
    <>
      <AppHeader username={user.username} />
      <div className={styles.page}>
        <Outlet />
      </div>
    </>
  );
}
