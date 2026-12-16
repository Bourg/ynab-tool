import { Link } from '@tanstack/react-router';

export default function NotFound() {
  return (
    <main>
      <h1>Page not found</h1>
      <p>The page you were looking for doesn&apos;t exist.</p>
      <Link to="/">Go home</Link>
    </main>
  );
}
