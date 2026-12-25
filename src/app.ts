import cors from 'cors';
// import express from 'express';
// import helmet from 'helmet';
import express, { type RequestHandler } from 'express';
import * as helmetModule from 'helmet';
const helmet = (helmetModule as unknown as { default: () => RequestHandler }).default;
// ------------------
import { pinoHttp } from 'pino-http';
import { connectDb } from './config/db.js';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { generalRateLimiter } from './middlewares/rateLimit.js';
import { errorHandler } from './middlewares/error.js';
import { notFoundHandler } from './middlewares/notFound.js';
import apiRouter from './routes.js';
import { paymentWebhook } from './modules/payment/payment.controller.js';

const app = express();
app.set('trust proxy', 1);

app.disable('x-powered-by');
app.use(helmet());
app.use(
  cors({
    origin: env.CLIENT_URL,
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  }),
);
app.use(pinoHttp({ logger }));
app.use(generalRateLimiter);

// Serverless (Vercel): ensure a cached DB connection exists per invocation.
// In tests the harness connects Mongoose itself, so this is a no-op there.
app.use((_req, _res, next) => {
  if (env.NODE_ENV === 'test') return next();
  connectDb()
    .then(() => next())
    .catch(next);
});

// Stripe webhook: raw body required for signature verification — must be
// mounted BEFORE `express.json` (Phase 8).
app.post('/api/v1/payments/webhook', express.raw({ type: 'application/json' }), paymentWebhook);

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));

app.use('/api/v1', apiRouter);

app.use(notFoundHandler);
app.use(errorHandler);

export default app;
