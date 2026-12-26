import pino from 'pino';
import { env } from './env.js';

export const logger = pino({
  level: env.NODE_ENV === 'test' ? 'silent' : env.NODE_ENV === 'production' ? 'info' : 'debug',
  // pino-http's request serializer copies req.headers wholesale, so redact
  // credentials/secrets wherever headers appear in a log record.
  redact: {
    censor: '[Redacted]',
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'req.headers["x-vercel-oidc-token"]',
      'req.headers["x-vercel-proxy-signature"]',
      'headers.authorization',
      'headers.cookie',
      'headers["x-vercel-oidc-token"]',
      'headers["x-vercel-proxy-signature"]',
    ],
  },
});
