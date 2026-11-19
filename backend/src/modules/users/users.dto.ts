import type { Session, User } from '@prisma/client';

/** The ONLY shape in which a user leaves the API. Never includes passwordHash. */
export function toUserDto(u: User) {
  return {
    id: u.id,
    role: u.role,
    status: u.status,
    loginId: u.loginId,
    name: u.name,
    email: u.email,
    phone: u.phone,
    mustChangePassword: u.mustChangePassword,
    lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
    archivedAt: u.archivedAt?.toISOString() ?? null,
    createdAt: u.createdAt.toISOString(),
    updatedAt: u.updatedAt.toISOString(),
  };
}
export type UserDto = ReturnType<typeof toUserDto>;

/** Snapshot for audit before/after. No secrets. */
export function auditSnapshot(u: User) {
  return {
    loginId: u.loginId,
    role: u.role,
    status: u.status,
    name: u.name,
    email: u.email,
    phone: u.phone,
  };
}

export function toSessionDto(s: Session, currentSessionId: string) {
  return {
    id: s.id,
    createdAt: s.createdAt.toISOString(),
    lastUsedAt: s.lastUsedAt.toISOString(),
    expiresAt: s.expiresAt.toISOString(),
    userAgent: s.userAgent,
    ip: s.ip,
    current: s.id === currentSessionId,
  };
}
