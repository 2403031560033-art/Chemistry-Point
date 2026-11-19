import type { AppDeps } from '../../deps.js';
import { PUBLIC, type RouteDef } from '../../http/route.js';

export function healthRoutes(deps: AppDeps): RouteDef[] {
  return [
    {
      method: 'get',
      path: '/health',
      access: PUBLIC,
      handler: (_req, res) => {
        res.json({ success: true, message: 'OK', data: { status: 'ok' }, meta: {} });
      },
    },
    {
      method: 'get',
      path: '/ready',
      access: PUBLIC,
      handler: async (_req, res) => {
        const checks = { database: false, redis: false };
        try {
          await deps.prisma.$queryRaw`SELECT 1`;
          checks.database = true;
        } catch {
          /* reported below */
        }
        try {
          checks.redis = (await deps.redis.ping()) === 'PONG';
        } catch {
          /* reported below */
        }
        const ready = checks.database && checks.redis;
        res.status(ready ? 200 : 503).json({
          success: ready,
          message: ready ? 'Ready' : 'Not ready',
          ...(ready ? { data: checks, meta: {} } : { code: 'NOT_READY', details: [checks] }),
        });
      },
    },
  ];
}
