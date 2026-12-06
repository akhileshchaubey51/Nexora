import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import { env } from './config/env.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { authRouter } from './routes/authRoutes.js';
import { userRouter } from './routes/userRoutes.js';
import { dashboardRouter } from './routes/dashboardRoutes.js';
import { meetingRouter } from './routes/meetingRoutes.js';
import { roomRouter } from './routes/roomRoutes.js';
import { chatRouter } from './routes/chatRoutes.js';
import { fileRouter } from './routes/fileRoutes.js';
import { whiteboardRouter } from './routes/whiteboardRoutes.js';
import { taskRouter } from './routes/taskRoutes.js';
import { aiRouter } from './routes/aiRoutes.js';
import { notificationRouter } from './routes/notificationRoutes.js';
import { adminRouter } from './routes/adminRoutes.js';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", "'unsafe-inline'", "'wasm-unsafe-eval'"],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'data:', 'https://fonts.gstatic.com'],
          imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
          mediaSrc: ["'self'", 'data:', 'blob:'],
          workerSrc: ["'self'", 'blob:'],
          connectSrc: ["'self'", 'ws:', 'wss:', 'https:'],
        },
      },
    })
  );

  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || env.allowedOrigins.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(null, false);
      },
      credentials: true,
    })
  );

  app.use(
    rateLimit({
      windowMs: 60 * 1000,
      max: 300,
      standardHeaders: true,
      legacyHeaders: false,
    })
  );

  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));
  app.use(cookieParser());

  app.get('/api/v1/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'nexora-api',
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.round(process.uptime()),
    });
  });

  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1/users', userRouter);
  app.use('/api/v1/dashboard', dashboardRouter);
  app.use('/api/v1/meetings', meetingRouter);
  app.use('/api/v1/rooms', roomRouter);
  app.use('/api/v1/chat', chatRouter);
  app.use('/api/v1/files', fileRouter);
  app.use('/api/v1/whiteboards', whiteboardRouter);
  app.use('/api/v1/tasks', taskRouter);
  app.use('/api/v1/ai', aiRouter);
  app.use('/api/v1/notifications', notificationRouter);
  app.use('/api/v1/admin', adminRouter);

  // In production (e.g. Render), serve the built Vite client on the same origin
  if (env.isProd) {
    const currentDir = path.dirname(fileURLToPath(import.meta.url));
    const clientDistDir = [
      path.resolve(currentDir, '../../client/dist'),
      path.resolve(process.cwd(), 'client/dist'),
      path.resolve(process.cwd(), '../client/dist'),
    ].find((dir) => fs.existsSync(path.join(dir, 'index.html')));

    if (clientDistDir) {
      app.use(express.static(clientDistDir));
      app.get(/^(?!\/api\/|\/socket\.io\/).*/, (_req, res) => {
        res.sendFile(path.join(clientDistDir, 'index.html'));
      });
    }
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
