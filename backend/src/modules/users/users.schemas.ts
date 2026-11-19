import { z } from 'zod';

/** D-47: Admin types the ID; 3-32 chars; letters, digits, dot, underscore, hyphen. */
export const LOGIN_ID_REGEX = /^[A-Za-z0-9._-]{3,32}$/;

export const loginIdSchema = z
  .string()
  .trim()
  .regex(LOGIN_ID_REGEX, 'ID must be 3-32 characters: letters, numbers, dot, underscore or hyphen.');

export const nameSchema = z.string().trim().min(1, 'Name is required.').max(120);

const emptyToNull = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? null : v);

export const optionalEmailSchema = z.preprocess(
  emptyToNull,
  z.string().trim().email('Enter a valid email address.').max(254).nullable().optional(),
);

export const optionalPhoneSchema = z.preprocess(
  emptyToNull,
  z
    .string()
    .trim()
    .regex(/^\+?[0-9][0-9 -]{6,19}$/, 'Enter a valid phone number.')
    .max(20)
    .nullable()
    .optional(),
);

/** Raw password field. Strength rules (D-43) are applied by the service for clear error codes. */
export const passwordFieldSchema = z.string().min(1, 'Password is required.').max(256);

export const uuidParam = z.string().uuid();

export const normalizeLoginId = (id: string) => id.trim().toLowerCase();
