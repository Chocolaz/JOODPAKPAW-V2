import { Router, Request, Response } from 'express';
import { checkDatabaseHealth } from '../database/prisma';
import { config } from '../config/env';
import { cacheService } from '../services/cache.service';

export const healthRouter = Router();

healthRouter.get('/health', async (_req: Request, res: Response) => {
  const [dbHealth, redisHealth] = await Promise.all([
    checkDatabaseHealth(),
    cacheService.ping(),
  ]);

  const healthPayload = {
    status: 'ok',
    uptime: Number(process.uptime().toFixed(2)),
    timestamp: new Date().toISOString(),
    environment: config.env,
    version: '2.0.0',
    services: {
      database: dbHealth,
      redis: redisHealth,
      storage: 'ready',
    },
    ml: {
      url: config.mlServiceUrl,
      timeoutMs: config.mlTimeoutMs,
      fallbackReady: true,
    },
  };

  res.status(200).json(healthPayload);
});
