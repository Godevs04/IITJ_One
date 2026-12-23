import type Redis from 'ioredis';
import { config } from '../config';
import { log } from '../utils/logger';

/**
 * Optional Redis client shared by every Phase 6 feature that benefits from
 * it (Socket.IO adapter, contributor/BusState cache, distributed rate
 * limiting, replay ring buffer). REDIS_URL unset or unreachable ⇒ every
 * caller falls back to its existing in-memory implementation automatically
 * — this module never throws, it just reports connected/disconnected.
 *
 * Soft runtime load: if `ioredis` is missing from node_modules, Redis stays
 * disconnected and callers use in-memory fallbacks. Types still come from
 * the package (a declared dependency) so tsc stays accurate for callers.
 */

type RedisCtor = typeof import('ioredis').default;

function loadRedisCtor(): RedisCtor | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('ioredis') as { default?: RedisCtor } & RedisCtor;
    return (mod.default ?? mod) as RedisCtor;
  } catch {
    return null;
  }
}

const RedisClient = loadRedisCtor();

let client: Redis | null = null;
let connected = false;
let connectAttempted = false;

/**
 * Quota circuit breaker. Hosted Redis plans (Upstash) reject every command once the request allowance is
 * spent ("ERR max requests limit exceeded"). Retrying cannot help until the allowance resets, so the first
 * such reply parks Redis for a cool-down: callers get `null` from getRedisClient() and use their in-memory
 * fallbacks without sending anything. After the cool-down one command is let through; if the allowance is
 * still spent, that single failure parks it again.
 */
const QUOTA_COOLDOWN_MS = 15 * 60 * 1000;
let suspendedUntil = 0;

export function isRedisQuotaError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err ?? '');
  return /max requests limit exceeded|max daily request limit|quota exceeded/i.test(message);
}

/** Parks Redis for the cool-down. Returns true when this call started a new suspension (so it is logged once). */
export function suspendRedisForQuota(now: number = Date.now()): boolean {
  const alreadySuspended = now < suspendedUntil;
  suspendedUntil = now + QUOTA_COOLDOWN_MS;
  if (!alreadySuspended) {
    log.warn('redis request quota exhausted — using in-memory fallbacks until the cool-down ends', {
      retryInMinutes: QUOTA_COOLDOWN_MS / 60_000,
    });
  }
  return !alreadySuspended;
}

export function isRedisSuspended(now: number = Date.now()): boolean {
  return now < suspendedUntil;
}

function createClient(): Redis {
  if (!RedisClient) {
    throw new Error('ioredis is not installed');
  }
  const redis = new RedisClient(config.redisUrl!, {
    lazyConnect: true,
    maxRetriesPerRequest: 2,
    retryStrategy: (times) => Math.min(times * 500, 5000),
    // ioredis calls this for every error reply. Reconnecting cannot fix a spent quota — it only produced a
    // connect → fail → close loop every few seconds — so that case parks Redis instead of reconnecting.
    reconnectOnError: (err) => {
      if (isRedisQuotaError(err)) {
        suspendRedisForQuota();
        return false;
      }
      return true;
    },
  });

  redis.on('ready', () => {
    connected = true;
    log.info('redis connected');
  });
  redis.on('error', (err) => {
    if (connected) log.warn('redis error', { error: err.message });
    connected = false;
  });
  redis.on('close', () => {
    if (connected) log.warn('redis connection closed — falling back to in-memory mode');
    connected = false;
  });

  return redis;
}

/** Call once at boot. Never throws — a failed/absent Redis just means every feature runs in-memory, exactly as it did before Phase 6. */
export async function initRedis(): Promise<void> {
  if (!config.redisUrl || connectAttempted) return;
  connectAttempted = true;
  if (!RedisClient) {
    log.warn('ioredis not installed — running in in-memory fallback mode');
    return;
  }
  client = createClient();
  try {
    await client.connect();
  } catch (err) {
    log.warn('redis initial connection failed — running in in-memory fallback mode', {
      error: (err as Error).message,
    });
  }
}

export function isRedisConnected(): boolean {
  return connected && !isRedisSuspended();
}

/** Returns the client only when actually connected — callers should always check this rather than assuming a non-null client is usable (ioredis queues commands while reconnecting, which we deliberately avoid relying on for these use cases). */
export function getRedisClient(): Redis | null {
  return connected && !isRedisSuspended() ? client : null;
}

/** For the Socket.IO adapter, which needs its own dedicated pub/sub connections regardless of the shared client's state — still gated by the same REDIS_URL/connected check. */
export function createRedisDuplicate(): Redis | null {
  if (!config.redisUrl || !RedisClient) return null;
  return createClient();
}

export async function disconnectRedis(): Promise<void> {
  if (client) {
    await client.quit().catch(() => undefined);
    client = null;
    connected = false;
  }
}

// Exported for unit tests only.
export const __testing = {
  QUOTA_COOLDOWN_MS,
  resetSuspension: () => {
    suspendedUntil = 0;
  },
};
