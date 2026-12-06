import http from 'node:http';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { initDatabase, closeDatabase } from './db/client.js';
import { createApp } from './app.js';
import { setupSocketServer } from './sockets/index.js';

async function bootstrap() {
  await initDatabase();

  const app = createApp();
  const httpServer = http.createServer(app);
  setupSocketServer(httpServer);

  httpServer.listen(env.port, () => {
    logger.info(
      {
        port: env.port,
        clientUrl: env.clientUrl,
        pglite: env.usePglite,
      },
      'NEXORA API & Realtime Server listening'
    );
  });

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Shutting down NEXORA server...');
    httpServer.close(async () => {
      await closeDatabase();
      process.exit(0);
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

bootstrap().catch((err) => {
  logger.error({ err }, 'Fatal error starting NEXORA server');
  process.exit(1);
});
