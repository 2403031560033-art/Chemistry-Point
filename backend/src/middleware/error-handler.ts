import type { NextFunction, Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import type { Logger } from 'pino';
import { ZodError } from 'zod';
import { AppError, ErrorCode } from '../lib/errors.js';

export function notFoundHandler(_req: Request, res: Response) {
  res.status(404).json({ success: false, message: 'Not found.', code: ErrorCode.NOT_FOUND, details: [] });
}

/** Central error handler. PRD §8 envelope. Never leaks stack traces or internal messages. */
export function errorHandler(logger: Logger) {
  return (err: unknown, req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof AppError) {
      res.status(err.status).json({ success: false, message: err.message, code: err.code, details: err.details });
      return;
    }
    if (err instanceof ZodError) {
      res.status(400).json({
        success: false,
        message: 'Validation failed.',
        code: ErrorCode.VALIDATION_ERROR,
        details: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      });
      return;
    }
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      res.status(409).json({ success: false, message: 'This record already exists.', code: ErrorCode.CONFLICT, details: [] });
      return;
    }
    const e = err as { type?: string; status?: number };
    if (e?.type === 'entity.parse.failed') {
      res.status(400).json({ success: false, message: 'Malformed JSON body.', code: ErrorCode.VALIDATION_ERROR, details: [] });
      return;
    }
    if (e?.type === 'entity.too.large') {
      res.status(413).json({ success: false, message: 'Request body too large.', code: ErrorCode.VALIDATION_ERROR, details: [] });
      return;
    }
    logger.error({ err, reqId: req.id }, 'Unhandled error');
    res.status(500).json({ success: false, message: 'Something went wrong. Please try again.', code: ErrorCode.INTERNAL, details: [] });
  };
}
