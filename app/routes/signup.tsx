import { createFileRoute, Link, useRouter } from '@tanstack/react-router';
import { createServerFn } from '@tanstack/react-start';

import AuthForm from '~/components/AuthForm';
import NarrowPage from '~/components/NarrowPage';
import { credentialsValidator, signupSchema } from '~/credentials';
import { checkSignupCode, createUser, withSafeErrors } from '~/server/auth';
import { setLoggedIn } from '~/server/session';

export const Route = createFileRoute('/signup')({
  component: Signup,
});

const signup = createServerFn({ method: 'POST' })
  .validator(credentialsValidator(signupSchema))
  .handler(({ data }) =>
    withSafeErrors(async () => {
      // First, so strangers can't probe which usernames are taken
      checkSignupCode(data.signupCode);
      const user = await createUser(data);
      await setLoggedIn(user);
    }),
  );

function Signup() {
  const router = useRouter();

  return (
    <NarrowPage>
      <h1>Create an account</h1>
      <AuthForm
        variant="signup"
        onSubmit={async (username, password, signupCode) => {
          await signup({ data: { username, password, signupCode } });
          await router.navigate({ to: '/ynab/connect' });
        }}
      />
      <p>
        Already have an account? <Link to="/login">Log in</Link>
      </p>
    </NarrowPage>
  );
}
