import type { Request } from 'express';
import type { AuditActor, AuditContext } from '../modules/audit/audit.service.js';
import { unauthenticated } from '../lib/errors.js';

export function auditContext(req: Request): AuditContext {
  return { ip: req.ip ?? null, userAgent: req.get('user-agent') ?? null };
}

export function actorOf(req: Request): AuditActor {
  const user = req.auth?.user;
  if (!user) throw unauthenticated();
  return { type: 'USER', id: user.id, loginId: user.loginId };
}

export function authOf(req: Request) {
  if (!req.auth) throw unauthenticated();
  return req.auth;
}
