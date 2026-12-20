import rateLimit, { ClientRateLimitInfo, IncrementResponse, Options, Store } from 'express-rate-limit';
import { cacheService } from '../services/cache.service';

interface MemoryBucket {
  totalHits: number;
  resetTime: number;
}

const MAX_MEMORY_BUCKETS = 10000;

/**
 * Dual-mode rate limit store: uses atomic Redis INCR/PEXPIRE when Redis is
 * connected (multi-instance safe), automatically falling back to a bounded
 * in-memory Map when REDIS_URL is unset or unreachable.
 */
class HybridRateLimitStore implements Store {
  public prefix: string;
  public localKeys = true;
  private windowMs = 60_000;
  private memory = new Map<string, MemoryBucket>();

  constructor(prefix: string) {
    this.prefix = prefix;
  }

  init(options: Options): void {
    this.windowMs = options.windowMs;
  }

  private getKey(key: string): string {
    return `${this.prefix}:${key}`;
  }

  private pruneExpired(now: number): void {
    if (this.memory.size < MAX_MEMORY_BUCKETS) return;
    for (const [k, bucket] of this.memory.entries()) {
      if (bucket.resetTime <= now) {
        this.memory.delete(k);
      }
    }
    if (this.memory.size >= MAX_MEMORY_BUCKETS) {
      const oldestKey = this.memory.keys().next().value;
      if (oldestKey !== undefined) {
        this.memory.delete(oldestKey);
      }
    }
  }

  async increment(key: string): Promise<IncrementResponse> {
    const namespacedKey = this.getKey(key);
    const redisResult = await cacheService.incrementRateLimit(namespacedKey, this.windowMs);
    if (redisResult) {
      return redisResult;
    }

    const now = Date.now();
    this.pruneExpired(now);
    const existing = this.memory.get(namespacedKey);
    if (!existing || existing.resetTime <= now) {
      const resetTime = now + this.windowMs;
      this.memory.set(namespacedKey, { totalHits: 1, resetTime });
      return { totalHits: 1, resetTime: new Date(resetTime) };
    }

    existing.totalHits += 1;
    return { totalHits: existing.totalHits, resetTime: new Date(existing.resetTime) };
  }

  async decrement(key: string): Promise<void> {
    const namespacedKey = this.getKey(key);
    const existing = this.memory.get(namespacedKey);
    if (existing && existing.totalHits > 0) {
      existing.totalHits -= 1;
    }
  }

  async resetKey(key: string): Promise<void> {
    const namespacedKey = this.getKey(key);
    this.memory.delete(namespacedKey);
    await cacheService.del(namespacedKey);
  }

  async get(key: string): Promise<ClientRateLimitInfo | undefined> {
    const namespacedKey = this.getKey(key);
    const existing = this.memory.get(namespacedKey);
    if (!existing || existing.resetTime <= Date.now()) {
      return undefined;
    }
    return { totalHits: existing.totalHits, resetTime: new Date(existing.resetTime) };
  }
}

const createLimiterHandler = (message: string) => (_req: any, res: any) => {
  res.status(429).json({
    code: 'RATE_LIMIT_EXCEEDED',
    message,
  });
};

const defaultOptions = {
  standardHeaders: true,
  legacyHeaders: false,
  validate: { ip: false, xForwardedForHeader: false, default: false },
  keyGenerator: (req: any) =>
    req.ip ||
    (req.headers['x-forwarded-for'] as string) ||
    req.socket?.remoteAddress ||
    '127.0.0.1',
  skip: () => process.env.NODE_ENV === 'test',
};

/**
 * 300 requests per 1 minute across /api/v1 (general abuse protection)
 */
export const generalApiLimiter = rateLimit({
  ...defaultOptions,
  store: new HybridRateLimitStore('rl:api'),
  windowMs: 1 * 60 * 1000,
  limit: 300,
  handler: createLimiterHandler(
    'Too many requests. Please slow down and try again in a minute.'
  ),
});

/**
 * 10 requests per 1 minute for /sign-in
 */
export const authLimiter = rateLimit({
  ...defaultOptions,
  store: new HybridRateLimitStore('rl:auth'),
  windowMs: 1 * 60 * 1000,
  limit: 10,
  handler: createLimiterHandler(
    'Too many sign-in attempts. Please try again after 1 minute.'
  ),
});

/**
 * 5 requests per 5 minutes for /sign-up and /resend-otp
 */
export const otpLimiter = rateLimit({
  ...defaultOptions,
  store: new HybridRateLimitStore('rl:otp'),
  windowMs: 5 * 60 * 1000,
  limit: 5,
  handler: createLimiterHandler(
    'Too many OTP requests. Please try again after 5 minutes.'
  ),
});

/**
 * 5 requests per 15 minutes for /forgot-password
 */
export const forgotPasswordLimiter = rateLimit({
  ...defaultOptions,
  store: new HybridRateLimitStore('rl:forgot'),
  windowMs: 15 * 60 * 1000,
  limit: 5,
  handler: createLimiterHandler(
    'Too many password reset requests. Please try again after 15 minutes.'
  ),
});

/**
 * 10 requests per 15 minutes for /verify-otp
 */
export const otpVerifyLimiter = rateLimit({
  ...defaultOptions,
  store: new HybridRateLimitStore('rl:otp_verify'),
  windowMs: 15 * 60 * 1000,
  limit: 10,
  handler: createLimiterHandler(
    'Too many OTP verification attempts. Please try again after 15 minutes.'
  ),
});

/**
 * 10 requests per 15 minutes for /reset-password
 */
export const passwordResetLimiter = rateLimit({
  ...defaultOptions,
  store: new HybridRateLimitStore('rl:pw_reset'),
  windowMs: 15 * 60 * 1000,
  limit: 10,
  handler: createLimiterHandler(
    'Too many password reset attempts. Please try again after 15 minutes.'
  ),
});

/**
 * 30 requests per 15 minutes for /refresh-token
 */
export const refreshTokenLimiter = rateLimit({
  ...defaultOptions,
  store: new HybridRateLimitStore('rl:refresh'),
  windowMs: 15 * 60 * 1000,
  limit: 30,
  handler: createLimiterHandler(
    'Too many token refresh requests. Please try again later.'
  ),
});
