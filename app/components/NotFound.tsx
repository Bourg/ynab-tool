import { Link } from '@tanstack/react-router';

import Notice from './Notice';

export default function NotFound() {
  return (
    <Notice
      title="Page not found"
      actions={<Link to="/">Go to your plans</Link>}
    >
      <p>
        There&apos;s nothing at this address. Check the link, or start from your
        plans.
      </p>
    </Notice>
  );
}
