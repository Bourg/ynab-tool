import { useId, useState } from 'react';

import styles from './AuthForm.module.css';

import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  USERNAME_MAX_LENGTH,
  USERNAME_MIN_LENGTH,
  USERNAME_PATTERN,
} from '~/credentials';

export interface AuthFormProps {
  /** Rejects with an Error whose message is shown in the form */
  onSubmit: (
    username: string,
    password: string,
    /** Empty for the login variant */
    signupCode: string,
  ) => Promise<void>;
  variant: 'login' | 'signup';
}

export default function AuthForm({ onSubmit, variant }: AuthFormProps) {
  const usernameId = useId();
  const passwordId = useId();
  const signupCodeId = useId();
  const errorId = useId();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isSignup = variant === 'signup';

  return (
    <form
      className={styles.form}
      aria-describedby={error ? errorId : undefined}
      onSubmit={async (e) => {
        e.preventDefault();

        const formData = new FormData(e.currentTarget);
        const username = formData.get('username') as string;
        const password = formData.get('password') as string;
        const signupCode = (formData.get('signupCode') ?? '') as string;

        setPending(true);
        setError(null);
        try {
          await onSubmit(username, password, signupCode);
        } catch (err) {
          setError(
            err instanceof Error && err.message
              ? err.message
              : 'Something went wrong. Please try again.',
          );
        } finally {
          setPending(false);
        }
      }}
    >
      <div className={styles.field}>
        <label htmlFor={usernameId}>Username</label>
        <input
          id={usernameId}
          name="username"
          type="text"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          required
          {...(isSignup
            ? {
                minLength: USERNAME_MIN_LENGTH,
                maxLength: USERNAME_MAX_LENGTH,
                pattern: USERNAME_PATTERN,
                title: `${USERNAME_MIN_LENGTH}-${USERNAME_MAX_LENGTH} letters, digits, ".", "_" or "-"`,
              }
            : {})}
        />
      </div>

      <div className={styles.field}>
        <label htmlFor={passwordId}>Password</label>
        <input
          id={passwordId}
          name="password"
          type="password"
          autoComplete={isSignup ? 'new-password' : 'current-password'}
          required
          minLength={isSignup ? PASSWORD_MIN_LENGTH : undefined}
          maxLength={PASSWORD_MAX_LENGTH}
        />
      </div>

      {isSignup && (
        <div className={styles.field}>
          <label htmlFor={signupCodeId}>Signup code</label>
          <input
            id={signupCodeId}
            name="signupCode"
            type="text"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            required
          />
        </div>
      )}

      {error && (
        <p id={errorId} role="alert">
          {error}
        </p>
      )}

      <button type="submit" className={styles.submit} disabled={pending}>
        {isSignup ? 'Sign up' : 'Log in'}
      </button>
    </form>
  );
}
