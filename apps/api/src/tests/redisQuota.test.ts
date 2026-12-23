import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import {
  __testing,
  getRedisClient,
  isRedisConnected,
  isRedisQuotaError,
  isRedisSuspended,
  suspendRedisForQuota,
} from '../services/redisClient';
import { RedisAwareStore } from '../middleware/redisAwareRateLimitStore';

describe('redis quota circuit breaker', () => {
  beforeEach(() => __testing.resetSuspension());

  it('recognises the Upstash quota reply and nothing else', () => {
    assert.equal(
      isRedisQuotaError(new Error('ERR max requests limit exceeded. Limit: 500000, Usage: 500000.')),
      true,
    );
    assert.equal(isRedisQuotaError(new Error('ERR max daily request limit exceeded')), true);
    assert.equal(isRedisQuotaError(new Error('READONLY You can\'t write against a read only replica.')), false);
    assert.equal(isRedisQuotaError(new Error('Connection is closed.')), false);
    assert.equal(isRedisQuotaError(undefined), false);
  });

  it('parks Redis for the cool-down, then lets traffic through again', () => {
    const t0 = 1_000_000;
    assert.equal(isRedisSuspended(t0), false);
    assert.equal(suspendRedisForQuota(t0), true);
    assert.equal(isRedisSuspended(t0 + 1), true);
    assert.equal(isRedisSuspended(t0 + __testing.QUOTA_COOLDOWN_MS - 1), true);
    assert.equal(isRedisSuspended(t0 + __testing.QUOTA_COOLDOWN_MS), false);
  });

  it('reports a new suspension once, and extends it on a repeat failure', () => {
    const t0 = 2_000_000;
    assert.equal(suspendRedisForQuota(t0), true);
    assert.equal(suspendRedisForQuota(t0 + 60_000), false);
    assert.equal(isRedisSuspended(t0 + __testing.QUOTA_COOLDOWN_MS + 30_000), true);
  });

  it('hides the client from callers while suspended', () => {
    suspendRedisForQuota();
    assert.equal(getRedisClient(), null);
    assert.equal(isRedisConnected(), false);
  });
});

describe('RedisAwareStore without Redis', () => {
  it('counts hits in memory and reports a reset time inside the window', async () => {
    const store = new RedisAwareStore('test');
    store.init({ windowMs: 60_000 } as never);
    // MemoryStore hands back one live record per key, so read each count before the next hit.
    assert.equal((await store.increment('1.2.3.4')).totalHits, 1);
    const second = await store.increment('1.2.3.4');
    assert.equal(second.totalHits, 2);
    assert.ok(second.resetTime instanceof Date);
    assert.ok(second.resetTime.getTime() - Date.now() <= 60_000);
    await store.resetKey('1.2.3.4');
    assert.equal((await store.increment('1.2.3.4')).totalHits, 1);
  });
});
