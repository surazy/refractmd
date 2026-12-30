import { describe, expect, it, vi } from 'vitest';
import { createCache, generateCacheKey } from '../src/core/index';

describe('cache', () => {
  it('stores, retrieves, and evicts least-recently-used entries', () => {
    const cache = createCache<string>({ maxEntries: 2, ttl: 1000, staleWhileRevalidate: 0 });
    cache.set('a', '1');
    cache.set('b', '2');
    // Touch 'a' so 'b' becomes LRU
    expect(cache.get('a')).toBe('1');
    cache.set('c', '3');

    expect(cache.get('b')).toBeUndefined();
    expect(cache.get('a')).toBe('1');
    expect(cache.get('c')).toBe('3');
    expect(cache.stats().evictions).toBe(1);
  });

  it('supports TTL and Stale-While-Revalidate (SWR) background refresh', async () => {
    let clock = 1000;
    const cache = createCache<string>({
      ttl: 100,
      staleWhileRevalidate: 200,
      now: () => clock,
    });

    const factory = vi
      .fn<() => Promise<string>>()
      .mockResolvedValueOnce('v1')
      .mockResolvedValueOnce('v2');

    // Initial miss
    const first = await cache.getOrSet('page', factory);
    expect(first).toEqual({ value: 'v1', status: 'miss' });
    expect(factory).toHaveBeenCalledTimes(1);

    // Fresh hit
    clock = 1050;
    const second = await cache.getOrSet('page', factory);
    expect(second).toEqual({ value: 'v1', status: 'hit' });
    expect(factory).toHaveBeenCalledTimes(1);

    // Stale hit -> serves v1 immediately while triggering background refresh to v2
    clock = 1150;
    const third = await cache.getOrSet('page', factory);
    expect(third).toEqual({ value: 'v1', status: 'stale' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(factory).toHaveBeenCalledTimes(2);

    // Next read gets freshly revalidated v2
    const fourth = await cache.getOrSet('page', factory);
    expect(fourth).toEqual({ value: 'v2', status: 'hit' });

    // Past TTL + SWR window -> miss
    clock = 2000;
    expect(cache.get('page')).toBeUndefined();
    expect(cache.stats().staleHits).toBe(1);
  });

  it('deduplicates concurrent in-flight misses', async () => {
    const cache = createCache<string>({ ttl: 5000 });
    const factory = vi.fn(async () => {
      await new Promise((r) => setTimeout(r, 15));
      return 'computed';
    });

    const [r1, r2] = await Promise.all([
      cache.getOrSet('k', factory),
      cache.getOrSet('k', factory),
    ]);

    expect(factory).toHaveBeenCalledTimes(1);
    expect(r1.value).toBe('computed');
    expect(r2.value).toBe('computed');
  });

  it('prunes expired entries and generates content-aware cache keys', () => {
    let clock = 0;
    const cache = createCache<string>({ ttl: 50, staleWhileRevalidate: 0, now: () => clock });
    cache.set('x', 'hello');
    clock = 100;
    expect(cache.prune()).toBe(1);
    expect(cache.size).toBe(0);

    const k1 = generateCacheKey('/docs', '<h1>A</h1>');
    const k2 = generateCacheKey('/docs', '<h1>A</h1>');
    const k3 = generateCacheKey('/docs', '<h1>B</h1>');
    expect(k1).toBe(k2);
    expect(k1).not.toBe(k3);
  });
});
