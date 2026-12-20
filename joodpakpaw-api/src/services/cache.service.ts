/**
 * Cache Service (Redis + Automatic In-Memory Fallback + Distributed Lock)
 * Uses ioredis when REDIS_URL is configured (non-test), failing safe to an
 * in-memory Map cache and lock store whenever Redis is unset or unreachable.
 */

import crypto from 'crypto';
import Redis from 'ioredis';
import { config } from '../config/env';

interface CacheEntry<T> {
  value: T;
  expiresAt: number | null;
}

interface LockEntry {
  token: string;
  expiresAt: number;
}

export interface CacheServiceOptions {
  redisUrl?: string;
  enableRedisInTest?: boolean;
}

export type RedisPingStatus = 'connected' | 'degraded' | 'in-memory-fallback';

const RELEASE_LOCK_LUA = `
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("del", KEYS[1])
else
  return 0
end
`;

const MAX_LOCAL_CACHE_ENTRIES = 2000;

export class CacheService {
  private cache = new Map<string, CacheEntry<any>>();
  private locks = new Map<string, LockEntry>();
  private cleanupTimer: NodeJS.Timeout | null = null;
  private readonly defaultTtlSeconds: number;
  private redis: Redis | null = null;

  constructor(
    defaultTtlSeconds: number = 60,
    cleanupIntervalMs: number = 30000,
    options?: CacheServiceOptions
  ) {
    this.defaultTtlSeconds = defaultTtlSeconds;

    const effectiveRedisUrl = (options?.redisUrl ?? config.redisUrl ?? '').trim();
    const isTestEnv = process.env.NODE_ENV === 'test';
    if (effectiveRedisUrl && (!isTestEnv || options?.enableRedisInTest)) {
      this.redis = new Redis(effectiveRedisUrl, {
        lazyConnect: true,
        maxRetriesPerRequest: 1,
        connectTimeout: 1500,
        enableOfflineQueue: false,
        retryStrategy: (times: number) => (times <= 3 ? Math.min(times * 200, 600) : null),
      });
      this.redis.on('error', () => {
        // Silent fail-safe: runtime falls back to in-memory cache/locks
      });
    }

    // Background cleanup of expired in-memory entries
    this.cleanupTimer = setInterval(() => {
      this.cleanupExpired();
    }, cleanupIntervalMs);

    // unref() ensures the timer does not keep Node.js process alive during CLI/tests
    if (this.cleanupTimer.unref) {
      this.cleanupTimer.unref();
    }
  }

  private isRedisReady(): boolean {
    return this.redis !== null && this.redis.status === 'ready';
  }

  /**
   * Retrieves a cached item by key. Checks Redis when ready, with automatic in-memory fallback.
   */
  public async get<T>(key: string): Promise<T | null> {
    if (this.isRedisReady()) {
      try {
        const raw = await this.redis!.get(key);
        return raw !== null ? (JSON.parse(raw) as T) : null;
      } catch {
        // Fall through to in-memory cache only on Redis error
      }
    }

    const entry = this.cache.get(key);
    if (!entry) {
      return null;
    }

    if (entry.expiresAt !== null && entry.expiresAt <= Date.now()) {
      this.cache.delete(key);
      return null;
    }

    return entry.value as T;
  }

  /**
   * Sets a key-value pair in cache with an optional TTL in seconds.
   */
  public async set<T>(
    key: string,
    value: T,
    ttlSeconds?: number
  ): Promise<void> {
    const ttl = ttlSeconds !== undefined ? ttlSeconds : this.defaultTtlSeconds;
    const expiresAt = ttl > 0 ? Date.now() + ttl * 1000 : null;

    if (!this.cache.has(key) && this.cache.size >= MAX_LOCAL_CACHE_ENTRIES) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey !== undefined) {
        this.cache.delete(oldestKey);
      }
    }

    this.cache.set(key, {
      value,
      expiresAt,
    });

    if (this.isRedisReady()) {
      try {
        const serialized = JSON.stringify(value);
        if (serialized !== undefined) {
          if (ttl > 0) {
            await this.redis!.set(key, serialized, 'EX', Math.ceil(ttl));
          } else {
            await this.redis!.set(key, serialized);
          }
        }
      } catch {
        // In-memory cache already updated above
      }
    }
  }

  /**
   * Deletes a specific key from both in-memory cache and Redis (if ready).
   */
  public async del(key: string): Promise<void> {
    this.cache.delete(key);
    if (this.isRedisReady()) {
      try {
        await this.redis!.del(key);
      } catch {
        // Non-blocking fallback
      }
    }
  }

  /**
   * Deletes all keys matching the specified prefix using SCAN (never KEYS *).
   * Returns the count of deleted keys.
   */
  public async delByPrefix(prefix: string): Promise<number> {
    let deletedCount = 0;
    for (const key of this.cache.keys()) {
      if (key.startsWith(prefix)) {
        this.cache.delete(key);
        deletedCount++;
      }
    }

    if (this.isRedisReady()) {
      try {
        let cursor = '0';
        const seen = new Set<string>();
        let redisTotalDeleted = 0;
        do {
          const [nextCursor, keys] = await this.redis!.scan(
            cursor,
            'MATCH',
            `${prefix}*`,
            'COUNT',
            100
          );
          cursor = nextCursor;
          if (Array.isArray(keys) && keys.length > 0) {
            const uncounted = keys.filter((k) => !seen.has(k));
            uncounted.forEach((k) => seen.add(k));
            const redisDeleted = await this.redis!.del(...keys);
            redisTotalDeleted += redisDeleted;
          }
        } while (cursor !== '0');
        deletedCount = Math.max(deletedCount, redisTotalDeleted);
      } catch {
        // Keep in-memory deletion count
      }
    }

    return deletedCount;
  }

  /**
   * Acquires a short-lived distributed lock via Redis SET NX EX, or an atomic
   * in-memory lock map when Redis is unconfigured or unavailable.
   * Returns a unique ownership token when acquired, or null if held by another worker.
   */
  public async acquireLock(key: string, ttlSeconds: number): Promise<string | null> {
    const safeTtl = Math.max(1, Math.ceil(ttlSeconds));
    const token = crypto.randomUUID();

    if (this.isRedisReady()) {
      try {
        const result = await this.redis!.set(key, token, 'EX', safeTtl, 'NX');
        return result === 'OK' ? token : null;
      } catch {
        // Fall through to in-memory lock store
      }
    }

    const now = Date.now();
    const existing = this.locks.get(key);
    if (existing && existing.expiresAt > now) {
      return null;
    }

    this.locks.set(key, {
      token,
      expiresAt: now + safeTtl * 1000,
    });
    return token;
  }

  /**
   * Releases a distributed lock only if the caller holds the matching token.
   */
  public async releaseLock(key: string, token: string): Promise<void> {
    const existing = this.locks.get(key);
    if (existing && existing.token === token) {
      this.locks.delete(key);
    }

    if (this.isRedisReady()) {
      try {
        await this.redis!.eval(RELEASE_LOCK_LUA, 1, key, token);
      } catch {
        // Lock will expire automatically via TTL
      }
    }
  }

  /**
   * Atomically increments a rate-limit counter in Redis with windowMs TTL.
   * Returns null when Redis is unconfigured or unavailable so the caller
   * can fall back seamlessly to an in-memory store.
   */
  public async incrementRateLimit(
    key: string,
    windowMs: number
  ): Promise<{ totalHits: number; resetTime: Date } | null> {
    if (!this.isRedisReady()) {
      return null;
    }

    const safeWindowMs = Math.max(1000, Math.ceil(windowMs));
    try {
      const totalHits = await this.redis!.incr(key);
      let pttl = await this.redis!.pttl(key);
      if (totalHits === 1 || pttl < 0) {
        await this.redis!.pexpire(key, safeWindowMs);
        pttl = safeWindowMs;
      }
      return {
        totalHits,
        resetTime: new Date(Date.now() + Math.max(0, pttl)),
      };
    } catch {
      return null;
    }
  }

  /**
   * Checks real Redis connectivity (with 1000ms bounded timeout) for /health reporting.
   */
  public async ping(): Promise<RedisPingStatus> {
    if (!this.redis) {
      return 'in-memory-fallback';
    }

    let timeoutHandle: NodeJS.Timeout | undefined;
    try {
      const timeoutPromise = new Promise<never>((_, reject) => {
        timeoutHandle = setTimeout(() => reject(new Error('Redis ping timeout')), 1000);
        if (timeoutHandle.unref) timeoutHandle.unref();
      });

      const checkPromise = (async () => {
        if (this.redis!.status === 'wait') {
          await this.redis!.connect();
        }
        return await this.redis!.ping();
      })();

      const pong = await Promise.race([checkPromise, timeoutPromise]);
      return pong === 'PONG' ? 'connected' : 'degraded';
    } catch {
      return 'degraded';
    } finally {
      if (timeoutHandle) clearTimeout(timeoutHandle);
    }
  }

  /**
   * Clears in-memory cache and lock entries (does not FLUSHALL shared Redis).
   */
  public async flush(): Promise<void> {
    this.cache.clear();
    this.locks.clear();
  }

  /**
   * Periodically purges expired entries from in-memory cache and lock stores.
   */
  private cleanupExpired(): void {
    const now = Date.now();
    for (const [key, entry] of this.cache.entries()) {
      if (entry.expiresAt !== null && entry.expiresAt <= now) {
        this.cache.delete(key);
      }
    }
    for (const [key, lock] of this.locks.entries()) {
      if (lock.expiresAt <= now) {
        this.locks.delete(key);
      }
    }
  }

  /**
   * Destroys cleanup timer, clears memory stores, and disconnects Redis cleanly.
   */
  public destroy(): void {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = null;
    }
    this.cache.clear();
    this.locks.clear();
    if (this.redis) {
      try {
        this.redis.disconnect();
      } catch {
        // Ignore disconnect errors on shutdown
      }
      this.redis = null;
    }
  }
}

export const cacheService = new CacheService();
