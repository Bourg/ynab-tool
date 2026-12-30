import { createFileRoute, Link, useRouter } from '@tanstack/react-router';
import { createServerFn } from '@tanstack/react-start';

import AuthForm from '~/components/AuthForm';
import NarrowPage from '~/components/NarrowPage';
import { credentialsValidator, loginSchema } from '~/credentials';
import { authenticate, withSafeErrors } from '~/server/auth';
import { setLoggedIn } from '~/server/session';

export const Route = createFileRoute('/login')({
  component: Login,
});

const login = createServerFn({ method: 'POST' })
  .validator(credentialsValidator(loginSchema))
  .handler(({ data }) =>
    withSafeErrors(async () => {
      const user = await authenticate(data);
      await setLoggedIn(user);
    }),
  );

function Login() {
  const router = useRouter();

  return (
    <NarrowPage>
      <h1>Log in</h1>
      <AuthForm
        variant="login"
        onSubmit={async (username, password) => {
          await login({ data: { username, password } });
          await router.navigate({ to: '/' });
        }}
      />
      <p>
        New here? <Link to="/signup">Create an account</Link>
      </p>
    </NarrowPage>
  );
}
