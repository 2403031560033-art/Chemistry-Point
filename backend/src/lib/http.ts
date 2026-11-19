import type { Response } from 'express';

/** PRD §8 success envelope. */
export function sendOk<T>(res: Response, data: T, opts: { status?: number; message?: string; meta?: object } = {}) {
  res.status(opts.status ?? 200).json({
    success: true,
    message: opts.message ?? 'OK',
    data,
    meta: opts.meta ?? {},
  });
}
