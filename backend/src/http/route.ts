import type { Role } from '@prisma/client';
import type { Request, Response } from 'express';

/**
 * Central route registry. EVERY endpoint is declared through this type so that:
 *  - access is explicit (public or a role list) - deny by default;
 *  - tests can enumerate all routes and prove each non-public route rejects anonymous callers.
 */
export type Access =
  | { kind: 'public' }
  | {
      kind: 'auth';
      roles: readonly Role[];
      /** Allowed while the user still has to change their password (D-02/D-45). */
      allowDuringPasswordChange?: boolean;
    };

export interface RouteDef {
  method: 'get' | 'post' | 'put' | 'patch' | 'delete';
  path: string;
  access: Access;
  /** Require the anti-CSRF header + Origin check (cookie-authenticated endpoints). */
  csrf?: boolean;
  handler: (req: Request, res: Response) => Promise<void> | void;
}

export const PUBLIC: Access = { kind: 'public' };
export const ALL_ROLES: readonly Role[] = ['ADMIN', 'MANAGER', 'TEACHER', 'STUDENT'];

export function access(roles: readonly Role[], opts: { allowDuringPasswordChange?: boolean } = {}): Access {
  return { kind: 'auth', roles, ...opts };
}
