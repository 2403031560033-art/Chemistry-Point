import type { Prisma, PrismaClient, ActorType } from '@prisma/client';
import { getPrisma } from '../../lib/prisma.js';

type Db = PrismaClient | Prisma.TransactionClient;

export interface AuditActor {
  type: ActorType;
  id?: string | null;
  loginId?: string | null;
}

export interface AuditContext {
  ip?: string | null;
  userAgent?: string | null;
}

export interface AuditEntry {
  actor: AuditActor;
  action: AuditAction;
  entityType?: string;
  entityId?: string;
  before?: Prisma.InputJsonValue;
  after?: Prisma.InputJsonValue;
  reason?: string | null;
  context?: AuditContext;
}

export const AuditAction = {
  AUTH_LOGIN_SUCCESS: 'AUTH_LOGIN_SUCCESS',
  AUTH_LOGIN_FAILED: 'AUTH_LOGIN_FAILED',
  AUTH_LOGOUT: 'AUTH_LOGOUT',
  AUTH_SESSION_REPLACED: 'AUTH_SESSION_REPLACED',
  AUTH_REFRESH_REUSE_DETECTED: 'AUTH_REFRESH_REUSE_DETECTED',
  AUTH_PASSWORD_CHANGED: 'AUTH_PASSWORD_CHANGED',
  ADMIN_PASSWORD_RESET: 'ADMIN_PASSWORD_RESET',
  SESSION_REVOKED: 'SESSION_REVOKED',
  ADMIN_BOOTSTRAPPED: 'ADMIN_BOOTSTRAPPED',
  ADMIN_RECOVERY_CLI: 'ADMIN_RECOVERY_CLI',
  USER_CREATED: 'USER_CREATED',
  USER_UPDATED: 'USER_UPDATED',
  USER_STATUS_CHANGED: 'USER_STATUS_CHANGED',
  USER_SELF_PROFILE_UPDATED: 'USER_SELF_PROFILE_UPDATED',
  SUBJECT_CREATED: 'SUBJECT_CREATED',
  SUBJECT_UPDATED: 'SUBJECT_UPDATED',
  SUBJECT_STATUS_CHANGED: 'SUBJECT_STATUS_CHANGED',
  TEACHER_CREATED: 'TEACHER_CREATED',
  TEACHER_UPDATED: 'TEACHER_UPDATED',
  TEACHER_STATUS_CHANGED: 'TEACHER_STATUS_CHANGED',
  STUDENT_CREATED: 'STUDENT_CREATED',
  STUDENT_UPDATED: 'STUDENT_UPDATED',
  STUDENT_STATUS_CHANGED: 'STUDENT_STATUS_CHANGED',
  COURSE_CREATED: 'COURSE_CREATED',
  COURSE_UPDATED: 'COURSE_UPDATED',
  COURSE_STATUS_CHANGED: 'COURSE_STATUS_CHANGED',
  BATCH_CREATED: 'BATCH_CREATED',
  BATCH_UPDATED: 'BATCH_UPDATED',
  BATCH_STATUS_CHANGED: 'BATCH_STATUS_CHANGED',
  BATCH_TEACHER_ASSIGNED: 'BATCH_TEACHER_ASSIGNED',
  BATCH_TEACHER_REMOVED: 'BATCH_TEACHER_REMOVED',
  BATCH_COURSE_LINKED: 'BATCH_COURSE_LINKED',
  BATCH_COURSE_UNLINKED: 'BATCH_COURSE_UNLINKED',
  ENROLMENT_CREATED: 'ENROLMENT_CREATED',
  ENROLMENT_STATUS_CHANGED: 'ENROLMENT_STATUS_CHANGED',
  ENROLMENT_TRANSFERRED: 'ENROLMENT_TRANSFERRED',
  CLASS_CREATED: 'CLASS_CREATED',
  CLASS_UPDATED: 'CLASS_UPDATED',
  CLASS_STATUS_CHANGED: 'CLASS_STATUS_CHANGED',
  CLASS_RECORDING_PUBLISHED: 'CLASS_RECORDING_PUBLISHED',
  CLASS_CONFLICT_OVERRIDDEN: 'CLASS_CONFLICT_OVERRIDDEN',
  MATERIAL_UPLOADED: 'MATERIAL_UPLOADED',
  MATERIAL_REPLACED: 'MATERIAL_REPLACED',
  MATERIAL_UPDATED: 'MATERIAL_UPDATED',
  MATERIAL_DELETED: 'MATERIAL_DELETED',
  RECORDED_LECTURE_CREATED: 'RECORDED_LECTURE_CREATED',
  RECORDED_LECTURE_UPDATED: 'RECORDED_LECTURE_UPDATED',
  RECORDED_LECTURE_DELETED: 'RECORDED_LECTURE_DELETED',
  PERMISSION_DENIED: 'PERMISSION_DENIED',
} as const;
export type AuditAction = (typeof AuditAction)[keyof typeof AuditAction];

const truncate = (v: string | null | undefined, n: number) => (v ? v.slice(0, n) : undefined);

/** Append an audit row. Never pass passwords, hashes or tokens in before/after. */
export async function writeAudit(entry: AuditEntry, db: Db = getPrisma()): Promise<void> {
  await db.auditLog.create({
    data: {
      actorType: entry.actor.type,
      actorId: entry.actor.id ?? undefined,
      actorLoginId: truncate(entry.actor.loginId, 32),
      action: entry.action,
      entityType: entry.entityType ?? undefined,
      entityId: entry.entityId ?? undefined,
      before: entry.before,
      after: entry.after,
      reason: truncate(entry.reason, 500),
      ip: truncate(entry.context?.ip, 64),
      userAgent: truncate(entry.context?.userAgent, 400),
    },
  });
}
