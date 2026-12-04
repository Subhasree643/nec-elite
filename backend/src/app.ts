import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { ERROR_CODES } from '@nec-elite/constants';
import { env } from './config/env';
import { adminRouter } from './modules/admin/admin.routes';
import { authRouter } from './modules/auth/auth.routes';
import { coordinatorRouter } from './modules/coordinator/coordinator.routes';
import { excelImportRouter } from './modules/excel-import/excel.routes';
import { notificationsRouter } from './modules/notifications/notifications.routes';
import { studentRouter } from './modules/student/student.routes';
import { errorHandler } from './utils/errors';

export function createApp() {
  const app = express();

  app.use(helmet());
  app.use(
    cors({
      origin: env.CORS_ORIGIN.split(',').map((o) => o.trim()),
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: env.NODE_ENV === 'test' ? 1000 : 100,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      success: false,
      error: {
        code: ERROR_CODES.RATE_LIMITED,
        message: 'Too many authentication attempts. Please try again later.',
      },
    },
  });

  app.get('/health', (_req, res) => {
    res.json({ success: true, data: { status: 'ok', service: 'nec-elite-backend' } });
  });

  app.use('/api/v1/auth', authLimiter, authRouter);
  app.use('/api/v1/admin', adminRouter);
  app.use('/api/v1/coordinator', coordinatorRouter);
  app.use('/api/v1/student', studentRouter);
  app.use('/api/v1/imports', excelImportRouter);
  app.use('/api/v1/notifications', notificationsRouter);

  app.use((_req, res) => {
    res.status(404).json({
      success: false,
      error: { code: ERROR_CODES.NOT_FOUND, message: 'Endpoint not found' },
    });
  });

  app.use(errorHandler);
  return app;
}
