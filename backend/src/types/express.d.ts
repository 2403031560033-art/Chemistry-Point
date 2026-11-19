import type { Session, User } from '@prisma/client';

declare global {
  namespace Express {
    interface Request {
      /** Set by the authenticate middleware after the token AND the DB session are verified. */
      auth?: { user: User; session: Session };
    }
  }
}

export {};
