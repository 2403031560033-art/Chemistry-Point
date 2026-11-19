import argon2 from 'argon2';
import { COMMON_PASSWORDS } from './common-passwords.js';
import { badRequest, ErrorCode } from './errors.js';

/** Argon2id parameters: OWASP minimum (19 MiB, t=2, p=1). */
const ARGON_OPTS = { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;

export function hashPassword(plain: string): Promise<string> {
  return argon2.hash(plain, ARGON_OPTS);
}

export async function verifyPassword(hash: string, plain: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, plain);
  } catch {
    return false;
  }
}

let dummyHash: Promise<string> | undefined;
/** Used when the login ID is unknown, so response time does not reveal whether an account exists. */
export async function verifyAgainstDummy(plain: string): Promise<void> {
  dummyHash ??= hashPassword('coachingos-dummy-password-for-timing');
  await verifyPassword(await dummyHash, plain);
}

/**
 * D-43: at least 8 characters, not on the common-password list, not equal to the login ID.
 * "Must differ from the password Admin set" is checked separately in change-password.
 * Returns a list of human-readable problems (empty = acceptable).
 */
export function passwordProblems(password: string, loginId?: string): string[] {
  const problems: string[] = [];
  if (password.length < PASSWORD_MIN) problems.push(`Use at least ${PASSWORD_MIN} characters.`);
  if (password.length > PASSWORD_MAX) problems.push(`Use at most ${PASSWORD_MAX} characters.`);
  const lower = password.toLowerCase();
  if (COMMON_PASSWORDS.has(lower)) problems.push('This password is too common. Choose a less predictable one.');
  if (loginId && lower === loginId.toLowerCase()) problems.push('The password must not be the same as the ID.');
  if (password.trim().length === 0) problems.push('The password must not be blank.');
  return problems;
}

export function assertPasswordAcceptable(password: string, loginId?: string): void {
  const problems = passwordProblems(password, loginId);
  if (problems.length > 0) {
    throw badRequest(
      ErrorCode.WEAK_PASSWORD,
      problems[0] ?? 'Password is not acceptable.',
      problems.map((message) => ({ path: 'password', message })),
    );
  }
}
