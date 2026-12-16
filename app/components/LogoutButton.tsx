import { useRouter } from '@tanstack/react-router';
import { useState } from 'react';

import { logout } from '~/authFunctions';

export default function LogoutButton() {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  return (
    <button
      type="button"
      className="secondary"
      disabled={pending}
      onClick={async () => {
        setPending(true);
        try {
          await logout();
        } finally {
          setPending(false);
        }
        await router.navigate({ to: '/login' });
        await router.invalidate();
      }}
    >
      Log out
    </button>
  );
}
