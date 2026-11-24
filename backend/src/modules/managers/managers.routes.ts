import type { PrismaClient, User } from '@prisma/client';
import { z } from 'zod';
import type { AppDeps } from '../../deps.js';
import { actorOf, auditContext, authOf } from '../../http/context.js';
import { access, type RouteDef } from '../../http/route.js';
import { ErrorCode, conflict, notFound } from '../../lib/errors.js';
import { sendOk } from '../../lib/http.js';
import { assertPasswordAcceptable, hashPassword } from '../../lib/password.js';
import { AuditAction, writeAudit, type AuditActor, type AuditContext } from '../audit/audit.service.js';
import { toUserDto } from '../users/users.dto.js';
import { permanentDeleteSchema } from '../users/users.routes.js';
import { UsersService, assertLoginIdNotReserved } from '../users/users.service.js';
import {
  loginIdSchema,
  nameSchema,
  normalizeLoginId,
  optionalEmailSchema,
  optionalPhoneSchema,
  passwordFieldSchema,
  uuidParam,
} from '../users/users.schemas.js';

const ADMIN_ONLY = access(['ADMIN']);

const createManagerSchema = z
  .object({
    loginId: loginIdSchema,
    name: nameSchema,
    initialPassword: passwordFieldSchema,
    email: optionalEmailSchema,
    phone: optionalPhoneSchema,
  })
  .strict();

const updateManagerSchema = z
  .object({
    loginId: loginIdSchema.optional(),
    name: nameSchema.optional(),
    email: optionalEmailSchema,
    phone: optionalPhoneSchema,
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update.' });

const statusSchema = z
  .object({
    status: z.enum(['ACTIVE', 'INACTIVE', 'ARCHIVED']),
    reason: z.string().trim().max(500).optional(),
  })
  .strict();

const resetPasswordSchema = z
  .object({
    newPassword: passwordFieldSchema,
  })
  .strict();

const listManagersQuery = z.object({
  includeArchived: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
  q: z
    .string()
    .trim()
    .max(64)
    .optional()
    .transform((v) => (v ? v : undefined)),
});

function idParam(raw: unknown): string {
  const parsed = uuidParam.safeParse(raw);
  if (!parsed.success) throw notFound('Manager not found.');
  return parsed.data;
}

export class ManagersService {
  constructor(private readonly prisma: PrismaClient) {}

  private async getManagerOrThrow(id: string): Promise<User> {
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user || user.role !== 'MANAGER') {
      throw notFound('Manager not found.');
    }
    return user;
  }

  async create(
    actor: AuditActor & { id: string },
    input: z.infer<typeof createManagerSchema>,
    ctx: AuditContext,
  ): Promise<User> {
    assertPasswordAcceptable(input.initialPassword, input.loginId);
    const loginIdNormalized = normalizeLoginId(input.loginId);

    await assertLoginIdNotReserved(this.prisma, loginIdNormalized);
    const existing = await this.prisma.user.findUnique({ where: { loginIdNormalized } });
    if (existing) {
      throw conflict(ErrorCode.LOGIN_ID_TAKEN, 'This ID is already in use or reserved.');
    }

    const passwordHash = await hashPassword(input.initialPassword);

    return this.prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          role: 'MANAGER',
          status: 'ACTIVE',
          loginId: input.loginId.trim(),
          loginIdNormalized,
          name: input.name,
          email: input.email ?? null,
          phone: input.phone ?? null,
          passwordHash,
          mustChangePassword: true,
          createdById: actor.id,
        },
      });

      await writeAudit(
        {
          actor,
          action: AuditAction.MANAGER_CREATED,
          entityType: 'User',
          entityId: created.id,
          after: {
            role: created.role,
            loginId: created.loginId,
            name: created.name,
            status: created.status,
          },
          context: ctx,
        },
        tx,
      );

      return created;
    });
  }

  async list(q: z.infer<typeof listManagersQuery>): Promise<User[]> {
    return this.prisma.user.findMany({
      where: {
        role: 'MANAGER',
        ...(q.includeArchived ? {} : { status: { not: 'ARCHIVED' } }),
        ...(q.q
          ? {
              OR: [
                { name: { contains: q.q, mode: 'insensitive' } },
                { loginId: { contains: q.q, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      orderBy: [{ createdAt: 'desc' }],
    });
  }

  async get(id: string): Promise<User> {
    return this.getManagerOrThrow(id);
  }

  async update(
    actor: AuditActor,
    id: string,
    input: z.infer<typeof updateManagerSchema>,
    ctx: AuditContext,
  ): Promise<User> {
    const before = await this.getManagerOrThrow(id);
    let loginIdNormalized: string | undefined;
    if (input.loginId !== undefined) {
      loginIdNormalized = normalizeLoginId(input.loginId);
      if (loginIdNormalized !== before.loginIdNormalized) {
        await assertLoginIdNotReserved(this.prisma, loginIdNormalized);
        const clash = await this.prisma.user.findUnique({ where: { loginIdNormalized } });
        if (clash) {
          throw conflict(ErrorCode.LOGIN_ID_TAKEN, 'This ID is already in use or reserved.');
        }
      }
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.user.update({
        where: { id },
        data: {
          ...(input.loginId !== undefined
            ? { loginId: input.loginId.trim(), loginIdNormalized }
            : {}),
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.email !== undefined ? { email: input.email } : {}),
          ...(input.phone !== undefined ? { phone: input.phone } : {}),
        },
      });

      await writeAudit(
        {
          actor,
          action: AuditAction.MANAGER_UPDATED,
          entityType: 'User',
          entityId: id,
          before: { loginId: before.loginId, name: before.name, phone: before.phone },
          after: { loginId: updated.loginId, name: updated.name, phone: updated.phone },
          context: ctx,
        },
        tx,
      );

      return updated;
    });
  }

  async changeStatus(
    actor: AuditActor,
    id: string,
    status: 'ACTIVE' | 'INACTIVE' | 'ARCHIVED',
    reason: string | undefined,
    ctx: AuditContext,
  ): Promise<User> {
    const before = await this.getManagerOrThrow(id);
    const now = new Date();

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.user.update({
        where: { id },
        data: {
          status,
          archivedAt: status === 'ARCHIVED' ? now : null,
        },
      });

      if (status !== 'ACTIVE') {
        await tx.session.updateMany({
          where: { userId: id, revokedAt: null },
          data: { revokedAt: now, revokedReason: 'STATUS_CHANGED' },
        });
      }

      await writeAudit(
        {
          actor,
          action: AuditAction.MANAGER_STATUS_CHANGED,
          entityType: 'User',
          entityId: id,
          before: { status: before.status },
          after: { status: updated.status },
          reason,
          context: ctx,
        },
        tx,
      );

      return updated;
    });
  }

  async resetPassword(
    actor: AuditActor,
    id: string,
    newPassword: string,
    ctx: AuditContext,
  ): Promise<User> {
    const target = await this.getManagerOrThrow(id);
    assertPasswordAcceptable(newPassword, target.loginId);
    const passwordHash = await hashPassword(newPassword);
    const now = new Date();

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.user.update({
        where: { id },
        data: { passwordHash, mustChangePassword: true, passwordChangedAt: null },
      });
      const revoked = await tx.session.updateMany({
        where: { userId: id, revokedAt: null },
        data: { revokedAt: now, revokedReason: 'PASSWORD_RESET_BY_ADMIN' },
      });
      await writeAudit(
        {
          actor,
          action: AuditAction.ADMIN_PASSWORD_RESET,
          entityType: 'User',
          entityId: id,
          after: {
            targetLoginId: target.loginId,
            targetRole: 'MANAGER',
            revokedSessions: revoked.count,
          },
          context: ctx,
        },
        tx,
      );
      return updated;
    });
  }
}

export function adminManagerRoutes(deps: AppDeps): RouteDef[] {
  const svc = new ManagersService(deps.prisma);
  const usersSvc = new UsersService(deps.prisma);

  return [
    {
      method: 'post',
      path: '/admin/managers',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const body = createManagerSchema.parse(req.body);
        const { user } = authOf(req);
        const actor = { ...actorOf(req), id: user.id };
        const created = await svc.create(actor, body, auditContext(req));
        sendOk(res, toUserDto(created), { status: 201, message: 'Manager account created.' });
      },
    },
    {
      method: 'get',
      path: '/admin/managers',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const q = listManagersQuery.parse(req.query);
        const items = await svc.list(q);
        sendOk(res, items.map(toUserDto));
      },
    },
    {
      method: 'get',
      path: '/admin/managers/:id',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const item = await svc.get(idParam(req.params.id));
        sendOk(res, toUserDto(item));
      },
    },
    {
      method: 'patch',
      path: '/admin/managers/:id',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const body = updateManagerSchema.parse(req.body);
        const updated = await svc.update(
          actorOf(req),
          idParam(req.params.id),
          body,
          auditContext(req),
        );
        sendOk(res, toUserDto(updated), { message: 'Manager account updated.' });
      },
    },
    {
      method: 'patch',
      path: '/admin/managers/:id/status',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const body = statusSchema.parse(req.body);
        const updated = await svc.changeStatus(
          actorOf(req),
          idParam(req.params.id),
          body.status,
          body.reason,
          auditContext(req),
        );
        sendOk(res, toUserDto(updated), { message: 'Manager status updated.' });
      },
    },
    {
      method: 'post',
      path: '/admin/managers/:id/reset-password',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const body = resetPasswordSchema.parse(req.body);
        const updated = await svc.resetPassword(
          actorOf(req),
          idParam(req.params.id),
          body.newPassword,
          auditContext(req),
        );
        sendOk(res, toUserDto(updated), {
          message: 'Manager password reset. They must change it at next sign-in.',
        });
      },
    },
    {
      method: 'delete',
      path: '/admin/managers/:id',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const body = permanentDeleteSchema.parse(req.body);
        const actor = { ...actorOf(req), id: authOf(req).user.id };
        const result = await usersSvc.permanentDelete(
          actor,
          idParam(req.params.id),
          body,
          auditContext(req),
          'MANAGER',
        );
        sendOk(res, result, {
          message: `Manager "${result.loginId}" permanently deleted and ID reserved.`,
        });
      },
    },
  ];
}
