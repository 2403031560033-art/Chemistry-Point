import type { CookieOptions, Response } from 'express';
import { z } from 'zod';
import type { AppDeps } from '../../deps.js';
import { sendOk } from '../../lib/http.js';
import { notFound } from '../../lib/errors.js';
import { ALL_ROLES, PUBLIC, access, type RouteDef } from '../../http/route.js';
import { auditContext, authOf } from '../../http/context.js';
import { optionalPhoneSchema, passwordFieldSchema, uuidParam } from '../users/users.schemas.js';
import { toSessionDto, toUserDto } from '../users/users.dto.js';
import { AuthService, type IssuedTokens } from './auth.service.js';

export const REFRESH_COOKIE = 'cos_rt';
export const REFRESH_COOKIE_PATH = '/api/v1/auth';

const loginSchema = z
  .object({
    loginId: z.string().trim().min(1, 'Enter your ID.').max(64),
    password: z.string().min(1, 'Enter your password.').max(256),
  })
  .strict();

const changePasswordSchema = z
  .object({
    currentPassword: passwordFieldSchema,
    newPassword: passwordFieldSchema,
  })
  .strict();

/** D-40: Self-update allows ONLY phone. Name, loginId, role, status, subject, batches are rejected (.strict()). */
const updateSelfProfileSchema = z
  .object({
    phone: optionalPhoneSchema,
  })
  .strict();

export function authRoutes(deps: AppDeps): RouteDef[] {
  const service = new AuthService(deps);

  const cookieOpts = (): CookieOptions => ({
    httpOnly: true,
    secure: deps.env.COOKIE_SECURE,
    sameSite: 'lax',
    path: REFRESH_COOKIE_PATH,
    ...(deps.env.COOKIE_DOMAIN ? { domain: deps.env.COOKIE_DOMAIN } : {}),
  });

  const issue = (res: Response, t: IssuedTokens, status = 200) => {
    res.cookie(REFRESH_COOKIE, t.refreshToken, {
      ...cookieOpts(),
      maxAge: Math.max(0, t.session.expiresAt.getTime() - Date.now()),
    });
    res.setHeader('Cache-Control', 'no-store');
    sendOk(
      res,
      {
        accessToken: t.accessToken,
        accessTokenExpiresIn: deps.env.ACCESS_TOKEN_TTL_SECONDS,
        sessionExpiresAt: t.session.expiresAt.toISOString(),
        user: toUserDto(t.user),
      },
      { status },
    );
  };

  const clearCookie = (res: Response) => res.clearCookie(REFRESH_COOKIE, cookieOpts());

  return [
    {
      method: 'post',
      path: '/auth/login',
      access: PUBLIC,
      handler: async (req, res) => {
        const body = loginSchema.parse(req.body);
        const tokens = await service.login(body.loginId, body.password, auditContext(req));
        issue(res, tokens);
      },
    },
    {
      method: 'post',
      path: '/auth/refresh',
      access: PUBLIC, // authenticated by the HttpOnly refresh cookie, protected by CSRF guard
      csrf: true,
      handler: async (req, res) => {
        try {
          const tokens = await service.refresh(req.cookies?.[REFRESH_COOKIE], auditContext(req));
          issue(res, tokens);
        } catch (err) {
          const code = (err as { code?: string }).code;
          if (code !== 'REFRESH_CONFLICT') clearCookie(res);
          throw err;
        }
      },
    },
    {
      method: 'post',
      path: '/auth/logout',
      access: access(ALL_ROLES, { allowDuringPasswordChange: true }),
      handler: async (req, res) => {
        const { user, session } = authOf(req);
        await service.logout(user, session, auditContext(req));
        clearCookie(res);
        sendOk(res, null, { message: 'Signed out.' });
      },
    },
    {
      method: 'get',
      path: '/auth/me',
      access: access(ALL_ROLES, { allowDuringPasswordChange: true }),
      handler: async (req, res) => {
        const { user, session } = authOf(req);
        sendOk(res, { user: toUserDto(user), sessionExpiresAt: session.expiresAt.toISOString() });
      },
    },
    {
      method: 'patch',
      path: '/auth/profile',
      access: access(ALL_ROLES),
      handler: async (req, res) => {
        const body = updateSelfProfileSchema.parse(req.body);
        const { user } = authOf(req);
        const updated = await service.updateOwnPhone(user, body.phone ?? null, auditContext(req));
        sendOk(res, { user: toUserDto(updated) }, { message: 'Profile updated.' });
      },
    },
    {
      method: 'post',
      path: '/auth/change-password',
      access: access(ALL_ROLES, { allowDuringPasswordChange: true }),
      handler: async (req, res) => {
        const body = changePasswordSchema.parse(req.body);
        const { user, session } = authOf(req);
        const updated = await service.changePassword(user, session, body.currentPassword, body.newPassword, auditContext(req));
        sendOk(res, { user: toUserDto(updated) }, { message: 'Password changed.' });
      },
    },
    {
      method: 'get',
      path: '/auth/sessions',
      access: access(ALL_ROLES),
      handler: async (req, res) => {
        const { user, session } = authOf(req);
        const sessions = await service.listSessions(user.id);
        sendOk(res, sessions.map((s) => toSessionDto(s, session.id)));
      },
    },
    {
      method: 'delete',
      path: '/auth/sessions/:id',
      access: access(ALL_ROLES),
      handler: async (req, res) => {
        const parsed = uuidParam.safeParse(req.params.id);
        if (!parsed.success) throw notFound('Session not found.');
        const { user } = authOf(req);
        await service.revokeOwnSession(user, parsed.data, auditContext(req));
        sendOk(res, null, { message: 'Session signed out.' });
      },
    },
  ];
}
