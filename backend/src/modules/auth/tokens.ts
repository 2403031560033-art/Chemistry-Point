import jwt from 'jsonwebtoken';
import type { Role } from '@prisma/client';
import { ErrorCode, unauthenticated } from '../../lib/errors.js';

const ISSUER = 'coachingos-api';
const AUDIENCE = 'coachingos-web';

export interface AccessClaims {
  sub: string;
  sid: string;
  role: Role;
}

export function signAccessToken(claims: AccessClaims, secret: string, ttlSeconds: number): string {
  return jwt.sign({ sid: claims.sid, role: claims.role }, secret, {
    algorithm: 'HS256',
    subject: claims.sub,
    expiresIn: ttlSeconds,
    issuer: ISSUER,
    audience: AUDIENCE,
  });
}

export function verifyAccessToken(token: string, secret: string): AccessClaims {
  try {
    const p = jwt.verify(token, secret, { algorithms: ['HS256'], issuer: ISSUER, audience: AUDIENCE });
    if (typeof p !== 'object' || typeof p.sub !== 'string' || typeof p.sid !== 'string') {
      throw unauthenticated();
    }
    return { sub: p.sub, sid: p.sid as string, role: p.role as Role };
  } catch (err) {
    if (err instanceof jwt.TokenExpiredError) {
      throw unauthenticated(ErrorCode.TOKEN_EXPIRED, 'Your access token expired.');
    }
    throw unauthenticated();
  }
}
