import { createFileRoute, Link, useRouter } from '@tanstack/react-router';
import { createServerFn } from '@tanstack/react-start';

import AuthForm from '~/components/AuthForm';
import { credentialsValidator, signupSchema } from '~/credentials';
import { createUser, withSafeErrors } from '~/server/auth';
import { setLoggedIn } from '~/server/session';

export const Route = createFileRoute('/signup')({
  component: Signup,
});

const signup = createServerFn({ method: 'POST' })
  .validator(credentialsValidator(signupSchema))
  .handler(({ data }) =>
    withSafeErrors(async () => {
      const user = await createUser(data);
      await setLoggedIn(user);
    }),
  );

function Signup() {
  const router = useRouter();

  return (
    <main>
      <AuthForm
        variant="signup"
        onSubmit={async (username, password) => {
          await signup({ data: { username, password } });
          await router.navigate({ to: '/ynab/connect' });
        }}
      />
      <Link to={'/login'}>Log In</Link>
    </main>
  );
}
