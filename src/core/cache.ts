import type { CacheOptions, CacheStats, CacheStatus } from './types';

interface CacheEntry<T> {
  value: T;
  createdAt: number;
  expiresAt: number;
  staleUntil: number;
  bytes: number;
}

export interface CacheLookupResult<T> {
  value: T;
  status: Exclude<CacheStatus, 'miss'>;
  ageMs: number;
}

const DEFAULT_MAX_ENTRIES = 500;
const DEFAULT_MAX_BYTES = 50 * 1024 * 1024; // 50 MiB
const DEFAULT_TTL = 5 * 60 * 1000; // 5 minutes
const DEFAULT_SWR = 60 * 1000; // 1 minute

function estimateValueBytes(value: unknown): number {
  if (typeof value === 'string') {
    return value.length * 2;
  }
  if (value instanceof Uint8Array) {
    return value.byteLength;
  }
  if (value && typeof value === 'object') {
    // Fast heuristic for TransformResult-like objects containing `markdown`
    const record = value as Record<string, unknown>;
    if (typeof record.markdown === 'string') {
      return record.markdown.length * 2 + 128;
    }
    try {
      return JSON.stringify(value).length * 2;
    } catch {
      return 256;
    }
  }
  return 64;
}

/**
 * Fast, Edge-compatible dual 32-bit FNV-1a hash (hex string).
 * Used to fingerprint HTML payloads for automatic cache invalidation.
 */
export function fastHash(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;

  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c ^ (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }

  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0)
    .toString(16)
    .padStart(8, '0')}`;
}

/**
 * Generate a deterministic cache key from a URL/path and optional HTML payload.
 */
export function generateCacheKey(urlOrPath: string, html?: string): string {
  if (html === undefined) {
    return urlOrPath;
  }
  return `${urlOrPath}::${html.length}:${fastHash(html)}`;
}

/**
 * Lightweight O(1) in-memory LRU cache with TTL and Stale-While-Revalidate (SWR)
 * support. Deduplicates concurrent revalidations per key to avoid thundering herds.
 */
export class LRUCache<T> {
  private readonly store = new Map<string, CacheEntry<T>>();
  private readonly inflight = new Map<string, Promise<T>>();
  private readonly maxEntries: number;
  private readonly maxBytes: number;
  private readonly ttl: number;
  private readonly staleWhileRevalidate: number;
  private readonly now: () => number;

  private byteSize = 0;
  private hits = 0;
  private staleHits = 0;
  private misses = 0;
  private evictions = 0;

  constructor(options: CacheOptions = {}) {
    this.maxEntries = Math.max(1, options.maxEntries ?? DEFAULT_MAX_ENTRIES);
    this.maxBytes = Math.max(1, options.maxBytes ?? DEFAULT_MAX_BYTES);
    this.ttl = Math.max(0, options.ttl ?? DEFAULT_TTL);
    this.staleWhileRevalidate = Math.max(
      0,
      options.staleWhileRevalidate ?? DEFAULT_SWR,
    );
    this.now = options.now ?? (() => Date.now());
  }

  /**
   * Look up an entry and return metadata including freshness status.
   * Expired entries past the SWR window are evicted immediately.
   */
  getEntry(key: string): CacheLookupResult<T> | undefined {
    const entry = this.store.get(key);
    if (!entry) {
      this.misses++;
      return undefined;
    }

    const currentTime = this.now();
    if (currentTime > entry.staleUntil) {
      this.deleteEntry(key, entry);
      this.misses++;
      return undefined;
    }

    // Refresh LRU order (delete + re-insert moves to MRU end)
    this.store.delete(key);
    this.store.set(key, entry);

    const ageMs = Math.max(0, currentTime - entry.createdAt);
    if (currentTime <= entry.expiresAt) {
      this.hits++;
      return { value: entry.value, status: 'hit', ageMs };
    }

    this.staleHits++;
    return { value: entry.value, status: 'stale', ageMs };
  }

  /**
   * Return the cached value if fresh or within SWR window, otherwise `undefined`.
   */
  get(key: string): T | undefined {
    return this.getEntry(key)?.value;
  }

  /**
   * Store a value in the cache, evicting least-recently-used entries if limits are exceeded.
   */
  set(key: string, value: T, ttlOverrideMs?: number, swrOverrideMs?: number): void {
    const existing = this.store.get(key);
    if (existing) {
      this.byteSize -= existing.bytes;
      this.store.delete(key);
    }

    const bytes = estimateValueBytes(value);
    if (bytes > this.maxBytes) {
      // Single value exceeds total memory budget; do not cache it.
      return;
    }

    const currentTime = this.now();
    const ttl = Math.max(0, ttlOverrideMs ?? this.ttl);
    const swr = Math.max(0, swrOverrideMs ?? this.staleWhileRevalidate);

    const entry: CacheEntry<T> = {
      value,
      createdAt: currentTime,
      expiresAt: currentTime + ttl,
      staleUntil: currentTime + ttl + swr,
      bytes,
    };

    this.store.set(key, entry);
    this.byteSize += bytes;

    this.evictIfNeeded();
  }

  /**
   * Retrieve a value from cache or compute it via `factory`.
   * When an entry is stale (within the SWR window), the stale value is returned
   * immediately while `factory` runs once in the background to refresh the cache.
   */
  async getOrSet(
    key: string,
    factory: () => T | Promise<T>,
    ttlOverrideMs?: number,
    swrOverrideMs?: number,
  ): Promise<{ value: T; status: CacheStatus }> {
    const existing = this.getEntry(key);

    if (existing?.status === 'hit') {
      return { value: existing.value, status: 'hit' };
    }

    if (existing?.status === 'stale') {
      // Kick off deduplicated background revalidation
      if (!this.inflight.has(key)) {
        const refreshPromise = Promise.resolve()
          .then(factory)
          .then((fresh) => {
            this.set(key, fresh, ttlOverrideMs, swrOverrideMs);
            return fresh;
          })
          .finally(() => {
            this.inflight.delete(key);
          });
        // Prevent unhandled rejection during background refresh
        refreshPromise.catch(() => {});
        this.inflight.set(key, refreshPromise);
      }

      return { value: existing.value, status: 'stale' };
    }

    const ongoing = this.inflight.get(key);
    if (ongoing) {
      const value = await ongoing;
      return { value, status: 'hit' };
    }

    const promise = Promise.resolve()
      .then(factory)
      .then((value) => {
        this.set(key, value, ttlOverrideMs, swrOverrideMs);
        return value;
      })
      .finally(() => {
        this.inflight.delete(key);
      });

    this.inflight.set(key, promise);
    const value = await promise;
    return { value, status: 'miss' };
  }

  /**
   * Synchronous helper for pure CPU transforms (e.g. HTML -> Markdown).
   * If stale, serves stale value and triggers `factory` asynchronously on microtask.
   */
  getOrSetSync(
    key: string,
    factory: () => T,
    ttlOverrideMs?: number,
    swrOverrideMs?: number,
  ): { value: T; status: CacheStatus } {
    const existing = this.getEntry(key);

    if (existing?.status === 'hit') {
      return { value: existing.value, status: 'hit' };
    }

    if (existing?.status === 'stale') {
      if (!this.inflight.has(key)) {
        const refreshPromise = Promise.resolve()
          .then(factory)
          .then((fresh) => {
            this.set(key, fresh, ttlOverrideMs, swrOverrideMs);
            return fresh;
          })
          .finally(() => {
            this.inflight.delete(key);
          });
        refreshPromise.catch(() => {});
        this.inflight.set(key, refreshPromise);
      }
      return { value: existing.value, status: 'stale' };
    }

    const value = factory();
    this.set(key, value, ttlOverrideMs, swrOverrideMs);
    return { value, status: 'miss' };
  }

  has(key: string): boolean {
    const entry = this.store.get(key);
    if (!entry) return false;
    if (this.now() > entry.staleUntil) {
      this.deleteEntry(key, entry);
      return false;
    }
    return true;
  }

  delete(key: string): boolean {
    const entry = this.store.get(key);
    if (!entry) return false;
    this.deleteEntry(key, entry);
    return true;
  }

  /**
   * Remove all entries that have passed their SWR expiration window.
   */
  prune(): number {
    const currentTime = this.now();
    let removed = 0;
    for (const [key, entry] of this.store) {
      if (currentTime > entry.staleUntil) {
        this.deleteEntry(key, entry);
        removed++;
      }
    }
    return removed;
  }

  clear(): void {
    this.store.clear();
    this.inflight.clear();
    this.byteSize = 0;
  }

  get size(): number {
    return this.store.size;
  }

  stats(): CacheStats {
    return {
      hits: this.hits,
      staleHits: this.staleHits,
      misses: this.misses,
      evictions: this.evictions,
      size: this.store.size,
      byteSize: this.byteSize,
    };
  }

  private deleteEntry(key: string, entry: CacheEntry<T>): void {
    this.store.delete(key);
    this.byteSize = Math.max(0, this.byteSize - entry.bytes);
  }

  private evictIfNeeded(): void {
    while (
      this.store.size > this.maxEntries ||
      this.byteSize > this.maxBytes
    ) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey === undefined) break;
      const oldestEntry = this.store.get(oldestKey);
      if (oldestEntry) {
        this.deleteEntry(oldestKey, oldestEntry);
      } else {
        this.store.delete(oldestKey);
      }
      this.evictions++;
    }
  }
}

/**
 * Factory helper for creating a typed {@link LRUCache}.
 */
export function createCache<T>(options: CacheOptions = {}): LRUCache<T> {
  return new LRUCache<T>(options);
}
