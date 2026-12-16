import { sql } from 'drizzle-orm';
import { db, getDatabaseProviderInfo } from '../db/index.ts';
import { rateLimitBuckets } from '../db/schema.ts';

interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();

// Periodically prune expired in-memory fallback buckets to bound memory.
setInterval(() => {
  const now = Date.now();
  for (const [key, bucket] of buckets.entries()) {
    if (bucket.resetAt <= now) {
      buckets.delete(key);
    }
  }
}, 60_000).unref();

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetEpochSeconds: number;
  retryAfterSeconds: number;
  store?: 'postgres' | 'memory';
}

export function checkRateLimit(key: string, limit: number, windowMs: number): RateLimitResult {
  const now = Date.now();
  let bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    bucket = { count: 0, resetAt: now + windowMs };
    buckets.set(key, bucket);
  }
  bucket.count += 1;
  const remaining = Math.max(0, limit - bucket.count);
  const retryAfterSeconds = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
  return {
    allowed: bucket.count <= limit,
    limit,
    remaining,
    resetEpochSeconds: Math.ceil(bucket.resetAt / 1000),
    retryAfterSeconds,
    store: 'memory',
  };
}

// Shared atomic PostgreSQL-backed rate limiter with fast in-memory fallback when DB is unset or slow.
// Never queries at boot; runs lazily only on incoming rate-limited requests.
export async function checkRateLimitDurable(
  key: string,
  limit: number,
  windowMs: number,
): Promise<RateLimitResult> {
  const safeKey = key.slice(0, 200);
  if (getDatabaseProviderInfo().mode === 'unset') {
    return checkRateLimit(safeKey, limit, windowMs);
  }
  const nextReset = new Date(Date.now() + windowMs);
  let timer: NodeJS.Timeout | null = null;
  try {
    const queryPromise = db
      .insert(rateLimitBuckets)
      .values({ key: safeKey, count: 1, resetAt: nextReset })
      .onConflictDoUpdate({
        target: rateLimitBuckets.key,
        set: {
          count: sql`CASE WHEN ${rateLimitBuckets.resetAt} <= NOW() THEN 1 ELSE ${rateLimitBuckets.count} + 1 END`,
          resetAt: sql`CASE WHEN ${rateLimitBuckets.resetAt} <= NOW() THEN ${nextReset} ELSE ${rateLimitBuckets.resetAt} END`,
        },
      })
      .returning({ count: rateLimitBuckets.count, resetAt: rateLimitBuckets.resetAt });

    const rows = await Promise.race([
      queryPromise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('rate limit DB timeout')), 1_500);
        timer.unref?.();
      }),
    ]);

    const row = rows[0];
    if (row) {
      const resetMs = row.resetAt instanceof Date ? row.resetAt.getTime() : new Date(row.resetAt).getTime();
      const remaining = Math.max(0, limit - Number(row.count));
      const retryAfterSeconds = Math.max(1, Math.ceil((resetMs - Date.now()) / 1000));
      return {
        allowed: Number(row.count) <= limit,
        limit,
        remaining,
        resetEpochSeconds: Math.ceil(resetMs / 1000),
        retryAfterSeconds,
        store: 'postgres',
      };
    }
  } catch (err) {
    console.warn(
      'Durable rate limit fallback to memory:',
      err instanceof Error ? err.message : 'unknown error',
    );
  } finally {
    if (timer) clearTimeout(timer);
  }
  return checkRateLimit(safeKey, limit, windowMs);
}
