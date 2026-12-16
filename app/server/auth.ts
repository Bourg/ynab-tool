import '@tanstack/react-start/server-only';
import { randomBytes, pbkdf2 } from 'node:crypto';

// PBKDF2 settings used by every hash stored so far
const auth = { saltLengthBytes: 32, keyLengthBytes: 128, iterations: 654321 };

export function newSalt(): string {
  return randomBytes(auth.saltLengthBytes).toString('hex');
}

export async function isCorrectPassword({
  providedPassword,
  expectedHashedPassword,
  salt,
}: {
  providedPassword: string;
  expectedHashedPassword: string;
  salt: string;
}) {
  const actualHashedPassword = await hashPassword({
    password: providedPassword,
    salt,
  });

  return actualHashedPassword === expectedHashedPassword;
}

export function hashPassword({
  password,
  salt,
}: {
  password: string;
  salt: string;
}): Promise<string> {
  return new Promise((resolve, reject) => {
    pbkdf2(
      password,
      salt,
      auth.iterations,
      auth.keyLengthBytes,
      'sha512',
      (err, hash) => {
        if (err == null) {
          resolve(hash.toString('hex'));
        } else {
          reject(err);
        }
      },
    );
  });
}
