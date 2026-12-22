import { pathToFileURL } from 'node:url';
import app from './app.js';
import { connectDb } from './config/db.js';
import { env } from './config/env.js';
import { logger } from './config/logger.js';

async function main(): Promise<void> {
  await connectDb();
  logger.info('Connected to MongoDB');
  app.listen(env.PORT, () => {
    logger.info(`Bechedaw API listening on http://localhost:${env.PORT}/api/v1`);
  });
}

const isRunDirectly =
  typeof process.argv[1] === 'string' && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isRunDirectly) {
  main().catch((err) => {
    logger.error({ err }, 'Failed to start server');
    process.exit(1);
  });
}

export default app;
