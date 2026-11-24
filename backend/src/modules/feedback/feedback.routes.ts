import { z } from 'zod';
import type { AppDeps } from '../../deps.js';
import { actorOf, auditContext } from '../../http/context.js';
import { access, type RouteDef } from '../../http/route.js';
import { notFound } from '../../lib/errors.js';
import { sendOk } from '../../lib/http.js';
import { AuditAction, writeAudit } from '../audit/audit.service.js';
import { normalizeAndValidateFeedbackUrl } from './feedback.validator.js';

const ADMIN_ONLY = access(['ADMIN']);
const STUDENT_ONLY = access(['STUDENT']);

const idParamSchema = z.object({
  id: z.string().uuid(),
});

const optionalText = (max: number) =>
  z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
    z.string().trim().max(max).nullable().optional(),
  );

const createFeedbackFormSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, 'Feedback form title is required.')
      .max(160, 'Title cannot exceed 160 characters.'),
    url: z.string().trim().min(1, 'Feedback form URL is required.').max(500),
    description: optionalText(500),
    isActive: z.boolean().optional().default(true),
  })
  .strict();

const updateFeedbackFormSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, 'Feedback form title is required.')
      .max(160, 'Title cannot exceed 160 characters.')
      .optional(),
    url: z.string().trim().min(1, 'Feedback form URL is required.').max(500).optional(),
    description: optionalText(500),
    isActive: z.boolean().optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update.' });

function idParam(raw: unknown): string {
  const parsed = idParamSchema.safeParse({ id: raw });
  if (!parsed.success) throw notFound('Feedback form link not found.');
  return parsed.data.id;
}

export function feedbackRoutes({ prisma }: AppDeps): RouteDef[] {
  return [
    // Admin lists all feedback form links (active and inactive)
    {
      method: 'get',
      path: '/admin/feedback-forms',
      access: ADMIN_ONLY,
      handler: async (_req, res) => {
        const forms = await prisma.feedbackFormLink.findMany({
          orderBy: [{ isActive: 'desc' }, { createdAt: 'desc' }],
        });
        sendOk(res, { forms });
      },
    },

    // Admin creates a feedback form link
    {
      method: 'post',
      path: '/admin/feedback-forms',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const body = createFeedbackFormSchema.parse(req.body);
        const normalizedUrl = normalizeAndValidateFeedbackUrl(body.url);
        const actor = actorOf(req);
        const ctx = auditContext(req);

        const created = await prisma.$transaction(async (tx) => {
          const form = await tx.feedbackFormLink.create({
            data: {
              title: body.title,
              url: normalizedUrl,
              description: body.description ?? null,
              isActive: body.isActive ?? true,
              createdById: actor.id ?? null,
            },
          });

          await writeAudit(
            {
              actor,
              action: AuditAction.FEEDBACK_FORM_CREATED,
              entityType: 'FeedbackFormLink',
              entityId: form.id,
              after: {
                title: form.title,
                url: form.url,
                description: form.description,
                isActive: form.isActive,
              },
              context: ctx,
            },
            tx,
          );

          return form;
        });

        sendOk(
          res,
          { form: created },
          { status: 201, message: 'Feedback form link created.' },
        );
      },
    },

    // Admin edits or activates/deactivates a feedback form link
    {
      method: 'patch',
      path: '/admin/feedback-forms/:id',
      access: ADMIN_ONLY,
      handler: async (req, res) => {
        const id = idParam(req.params.id);
        const body = updateFeedbackFormSchema.parse(req.body);

        const existing = await prisma.feedbackFormLink.findUnique({ where: { id } });
        if (!existing) {
          throw notFound('Feedback form link not found.');
        }

        const nextUrl =
          body.url !== undefined ? normalizeAndValidateFeedbackUrl(body.url) : existing.url;
        const nextTitle = body.title ?? existing.title;
        const nextDescription =
          body.description !== undefined ? body.description : existing.description;
        const nextIsActive = body.isActive ?? existing.isActive;

        const actor = actorOf(req);
        const ctx = auditContext(req);

        const updated = await prisma.$transaction(async (tx) => {
          const form = await tx.feedbackFormLink.update({
            where: { id },
            data: {
              title: nextTitle,
              url: nextUrl,
              description: nextDescription,
              isActive: nextIsActive,
            },
          });

          const auditAction =
            existing.isActive && !form.isActive
              ? AuditAction.FEEDBACK_FORM_DEACTIVATED
              : AuditAction.FEEDBACK_FORM_UPDATED;

          await writeAudit(
            {
              actor,
              action: auditAction,
              entityType: 'FeedbackFormLink',
              entityId: form.id,
              before: {
                title: existing.title,
                url: existing.url,
                description: existing.description,
                isActive: existing.isActive,
              },
              after: {
                title: form.title,
                url: form.url,
                description: form.description,
                isActive: form.isActive,
              },
              context: ctx,
            },
            tx,
          );

          return form;
        });

        sendOk(res, { form: updated }, { message: 'Feedback form link updated.' });
      },
    },

    // All active students (including Ranker students) view only ACTIVE feedback form links
    {
      method: 'get',
      path: '/student/feedback-forms',
      access: STUDENT_ONLY,
      handler: async (_req, res) => {
        const forms = await prisma.feedbackFormLink.findMany({
          where: { isActive: true },
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            title: true,
            url: true,
            description: true,
            createdAt: true,
          },
        });
        sendOk(res, { forms });
      },
    },
  ];
}
