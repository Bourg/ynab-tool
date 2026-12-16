import type { ErrorComponentProps } from '@tanstack/react-router';
import { Link, useRouter } from '@tanstack/react-router';

// Used as the router's defaultErrorComponent, so it renders in place of the
// route that failed (inside any parent layouts).
export default function DefaultErrorComponent({ error }: ErrorComponentProps) {
  const router = useRouter();

  return (
    <main>
      <h1>Something went wrong</h1>
      <p>An unexpected error occurred. Please try again.</p>
      <p>
        {/* invalidate() reruns the loaders and clears the error boundary */}
        <button type="button" onClick={() => void router.invalidate()}>
          Try again
        </button>{' '}
        <Link to="/">Go home</Link>
      </p>
      {/* Never show error details in production: they can include server internals */}
      {import.meta.env.DEV && (
        <pre>{error instanceof Error ? error.stack : String(error)}</pre>
      )}
    </main>
  );
}
