import { z } from 'zod';
import type { AppDeps } from '../../deps.js';
import { sendOk } from '../../lib/http.js';
import { notFound } from '../../lib/errors.js';
import { access, type RouteDef } from '../../http/route.js';
import { actorOf, auditContext, authOf } from '../../http/context.js';
import { toUserDto } from './users.dto.js';
import { UsersService } from './users.service.js';
import {
  loginIdSchema,
  nameSchema,
  optionalEmailSchema,
  optionalPhoneSchema,
  passwordFieldSchema,
  uuidParam,
} from './users.schemas.js';

const ADMIN_ONLY = access(['ADMIN']);

const roleEnum = z.enum(['ADMIN', 'MANAGER', 'TEACHER', 'STUDENT']);
const statusEnum = z.enum(['ACTIVE', 'INACTIVE', 'ARCHIVED']);

// .strict(): unknown fields (e.g. status, passwordHash, mustChangePassword) are rejected - no mass assignment.
const createSchema = z
  .object({
    role: roleEnum, // D-39: Admin may create another Admin
    loginId: loginIdSchema,
    name: nameSchema,
    initialPassword: passwordFieldSchema,
    email: optionalEmailSchema,
    phone: optionalPhoneSchema,
  })
  .strict();

// Role and status are deliberately NOT editable here (no role escalation; status has its own audited endpoint).
const updateSchema = z
  .object({
    loginId: loginIdSchema.optional(),
    name: nameSchema.optional(),
    email: optionalEmailSchema,
    phone: optionalPhoneSchema,
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update.' });

const resetSchema = z.object({ newPassword: passwordFieldSchema }).strict();

const statusSchema = z
  .object({
    status: statusEnum,
    reason: z.string().trim().max(500).optional(),
  })
  .strict();

export const permanentDeleteSchema = z
  .object({
    confirmLoginId: z.string().trim().min(1, 'Please type the person login ID to confirm deletion.').max(64),
    reason: z.string().trim().min(1, 'A reason is required for permanent deletion.').max(500),
  })
  .strict();

const listQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  role: roleEnum.optional(),
  status: statusEnum.optional(),
  q: z.string().trim().max(64).optional().transform((v) => (v ? v : undefined)),
});

function idParam(raw: unknown): string {
  const parsed = uuidParam.safeParse(raw);
  if (!parsed.success) throw notFound('User not found.');
  return parsed.data;
}

export function userRoutes(deps: AppDeps): RouteDef[] {
  const service = new UsersService(deps.prisma);
  const admin = (req: Parameters<RouteDef['handler']>[0]) => ({ ...actorOf(req), id: authOf(req).user.id });

  return [
    {
      method: 'post',
      path: '/admin/users',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const body = createSchema.parse(req.body);
        const user = await service.create(admin(req), body, auditContext(req));
        sendOk(res, toUserDto(user), { status: 201, message: 'Account created.' });
      },
    },
    {
      method: 'get',
      path: '/admin/users',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const q = listQuery.parse(req.query);
        const { items, total } = await service.list(q);
        sendOk(res, items.map(toUserDto), { meta: { page: q.page, pageSize: q.pageSize, total } });
      },
    },
    {
      method: 'get',
      path: '/admin/users/:id',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        sendOk(res, toUserDto(await service.get(idParam(req.params.id))));
      },
    },
    {
      method: 'patch',
      path: '/admin/users/:id',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const body = updateSchema.parse(req.body);
        const user = await service.update(admin(req), idParam(req.params.id), body, auditContext(req));
        sendOk(res, toUserDto(user), { message: 'Account updated.' });
      },
    },
    {
      method: 'post',
      path: '/admin/users/:id/reset-password',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const body = resetSchema.parse(req.body);
        const user = await service.resetPassword(admin(req), idParam(req.params.id), body.newPassword, auditContext(req));
        sendOk(res, toUserDto(user), { message: 'Password reset. The user must change it at next sign-in.' });
      },
    },
    {
      method: 'patch',
      path: '/admin/users/:id/status',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const body = statusSchema.parse(req.body);
        const user = await service.changeStatus(admin(req), idParam(req.params.id), body.status, body.reason, auditContext(req));
        sendOk(res, toUserDto(user), { message: 'Status updated.' });
      },
    },
    {
      method: 'delete',
      path: '/admin/users/:id',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const body = permanentDeleteSchema.parse(req.body);
        const result = await service.permanentDelete(
          admin(req),
          idParam(req.params.id),
          body,
          auditContext(req),
        );
        sendOk(res, result, {
          message: `Account "${result.loginId}" permanently deleted and ID reserved.`,
        });
      },
    },
  ];
}
