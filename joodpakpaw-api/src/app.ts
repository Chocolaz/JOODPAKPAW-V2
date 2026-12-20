import express, { Application, Request, Response } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import { config } from './config/env';
import { healthRouter } from './routes/health.routes';
import { v1Router } from './routes/v1.routes';
import { errorHandler, notFoundHandler } from './middlewares/errorHandler';
import { generalApiLimiter } from './middlewares/rateLimiter';

export function createApp(): Application {
  const app: Application = express();
  app.set('trust proxy', 1);

  // Security headers
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      contentSecurityPolicy: false,
    })
  );

  // CORS configuration
  const isProdBoot =
    process.env.NODE_ENV === 'production' || config.env === 'production';
  const allowedOrigins = Array.from(
    new Set(
      [
        config.frontendUrl,
        ...config.corsOrigins,
        ...(isProdBoot ? [] : ['http://localhost:3000', 'http://127.0.0.1:3000']),
      ].filter(Boolean)
    )
  );

  app.use(
    cors({
      origin: (origin, callback) => {
        const isProd =
          process.env.NODE_ENV === 'production' || config.env === 'production';

        // Allow requests with no origin (e.g. mobile apps, curl, server-to-server)
        if (!origin || allowedOrigins.includes(origin)) {
          callback(null, true);
        } else if (
          !isProd &&
          (origin.endsWith('.vercel.app') ||
            origin.startsWith('http://localhost:'))
        ) {
          callback(null, true);
        } else if (isProd && config.corsOrigins.includes(origin)) {
          callback(null, true);
        } else if (isProd) {
          // Strictly omit CORS headers for untrusted origins in production
          callback(null, false);
        } else {
          callback(null, true); // Allow dev access while maintaining headers
        }
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
    })
  );

  // Request logging
  if (config.env !== 'test') {
    app.use(morgan(config.env === 'production' ? 'combined' : 'dev'));
  }

  // Body parsers
  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));

  // Root route
  app.get('/', (_req: Request, res: Response) => {
    res.status(200).json({
      name: 'JoodPakPaw API Server',
      version: '2.0.0',
      status: 'operational',
      documentation: '/api/v1',
      health: '/health',
    });
  });

  // Health check routes (/health and /api/v1/health) — never throttled
  app.use('/', healthRouter);
  app.use('/api/v1', healthRouter);

  // General API rate limiting (Redis-backed with in-memory fallback)
  app.use('/api/v1', generalApiLimiter);

  // API v1 routes
  app.use('/api/v1', v1Router);

  // 404 & Error handlers
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
