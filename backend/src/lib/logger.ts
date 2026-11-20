import pino, { type DestinationStream, type Logger } from 'pino';

/**
 * Paths that must never appear in logs (Global Rules: never log passwords or tokens).
 * pino-http does not log request bodies; these cover headers and any object we log explicitly.
 */
export const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers.apikey',
  'res.headers["set-cookie"]',
  '*.password',
  '*.currentPassword',
  '*.newPassword',
  '*.initialPassword',
  '*.passwordHash',
  '*.accessToken',
  '*.refreshToken',
  '*.token',
  '*.serviceRoleKey',
  '*.SUPABASE_SERVICE_ROLE_KEY',
];

export function createLogger(level: string, destination?: DestinationStream): Logger {
  return pino(
    {
      level,
      redact: { paths: REDACT_PATHS, censor: '[REDACTED]' },
      base: { service: 'coachingos-api' },
      timestamp: pino.stdTimeFunctions.isoTime,
    },
    destination,
  );
}
