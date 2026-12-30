import type { ErrorComponentProps } from '@tanstack/react-router';
import { Link, useRouter } from '@tanstack/react-router';

import Notice from './Notice';

// Used as the router's defaultErrorComponent, so it renders in place of the
// route that failed (inside any parent layouts).
export default function DefaultErrorComponent({ error }: ErrorComponentProps) {
  const router = useRouter();

  return (
    <Notice
      title="Something went wrong"
      actions={
        <>
          {/* invalidate() reruns the loaders and clears the error boundary */}
          <button type="button" onClick={() => void router.invalidate()}>
            Try again
          </button>
          <Link to="/">Go to your plans</Link>
        </>
      }
    >
      <p>
        This page couldn&apos;t load. Try again, and if it keeps failing, come
        back in a few minutes.
      </p>
      {/* Never show error details in production: they can include server internals */}
      {import.meta.env.DEV && (
        <pre>{error instanceof Error ? error.stack : String(error)}</pre>
      )}
    </Notice>
  );
}
