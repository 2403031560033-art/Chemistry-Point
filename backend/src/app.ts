import { randomUUID } from 'node:crypto';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import type { AppDeps } from './deps.js';
import { registerRoutes } from './http/register.js';
import type { RouteDef } from './http/route.js';
import { errorHandler, notFoundHandler } from './middleware/error-handler.js';
import { authRoutes } from './modules/auth/auth.routes.js';
import { assessmentRoutes } from './modules/assessments/assessments.routes.js';
import { subjectiveRoutes } from './modules/assessments/subjective.routes.js';
import { attendanceRoutes } from './modules/attendance/attendance.routes.js';
import { portalAcademicRoutes } from './modules/academic-portal/portal.routes.js';
import { adminBatchRoutes } from './modules/batches/batches.routes.js';
import { classRoutes } from './modules/classes/classes.routes.js';
import { courseRoutes } from './modules/courses/courses.routes.js';
import { healthRoutes } from './modules/health/health.routes.js';
import { materialRoutes } from './modules/materials/materials.routes.js';
import { recordedLectureRoutes } from './modules/recorded-lectures/recorded-lectures.routes.js';
import { adminStudentRoutes } from './modules/students/students.routes.js';
import { subjectRoutes } from './modules/subjects/subjects.routes.js';
import { adminTeacherRoutes } from './modules/teachers/teachers.routes.js';
import { adminManagerRoutes } from './modules/managers/managers.routes.js';
import { feeRoutes } from './modules/fees/fees.routes.js';
import { feedbackRoutes } from './modules/feedback/feedback.routes.js';
import { notificationRoutes } from './modules/notifications/notifications.routes.js';
import { rankerRoutes } from './modules/ranker/ranker.routes.js';
import { reportRoutes } from './modules/reports/reports.routes.js';
import { userRoutes } from './modules/users/users.routes.js';

export const API_PREFIX = '/api/v1';

export function buildRoutes(deps: AppDeps): RouteDef[] {
  return [
    ...healthRoutes(deps),
    ...authRoutes(deps),
    ...userRoutes(deps),
    ...subjectRoutes(deps),
    ...courseRoutes(deps),
    ...adminTeacherRoutes(deps),
    ...adminManagerRoutes(deps),
    ...adminStudentRoutes(deps),
    ...adminBatchRoutes(deps),
    ...portalAcademicRoutes(deps),
    ...classRoutes(deps),
    ...materialRoutes(deps),
    ...recordedLectureRoutes(deps),
    ...attendanceRoutes(deps),
    ...assessmentRoutes(deps),
    ...subjectiveRoutes(deps),
    ...feeRoutes(deps),
    ...rankerRoutes(deps),
    ...feedbackRoutes(deps),
    ...notificationRoutes(deps),
    ...reportRoutes(deps),
  ];
}

export function createApp(deps: AppDeps): Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', deps.env.TRUST_PROXY);

  app.use(
    pinoHttp({
      logger: deps.logger,
      genReqId: (req, res) => {
        const id = randomUUID();
        res.setHeader('X-Request-Id', id);
        return id;
      },
      // Request bodies are never logged; headers with credentials are redacted in lib/logger.ts.
      serializers: {
        req: (req: { id: string; method: string; url: string; headers: Record<string, unknown> }) => ({
          id: req.id,
          method: req.method,
          url: req.url,
          headers: req.headers,
        }),
      },
    }),
  );
  app.use(
    helmet({
      contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
      crossOriginResourcePolicy: { policy: 'same-site' },
    }),
  );
  if (deps.env.APP_ENV === 'staging') {
    app.use((_req, res, next) => {
      res.setHeader('X-Robots-Tag', 'noindex, nofollow');
      next();
    });
  }
  app.get('/robots.txt', (_req, res) => {
    res.type('text/plain');
    if (deps.env.APP_ENV === 'staging') {
      res.send('User-agent: *\nDisallow: /\n');
      return;
    }
    res.send('User-agent: *\nDisallow: /api/\n');
  });
  app.use(
    cors({
      origin: (origin, cb) => cb(null, !origin || deps.env.CLIENT_ORIGIN.includes(origin)),
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  const api = express.Router();
  const routes = buildRoutes(deps);
  registerRoutes(api, routes, deps);
  app.use(API_PREFIX, api);
  app.locals.routes = routes;

  app.use(notFoundHandler);
  app.use(errorHandler(deps.logger));
  return app;
}
