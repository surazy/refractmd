import type { CacheStatus } from './types';

export interface TelemetryEvent {
  timestamp: number;
  url: string;
  matched: boolean;
  reason?: 'accept-header' | 'user-agent' | 'query-param' | 'markdown-extension';
  agent?: string;
  cacheStatus?: CacheStatus;
  notModified?: boolean;
  htmlBytes?: number;
  markdownBytes?: number;
  tokensSaved?: number;
  durationMs?: number;
}

export interface TelemetrySnapshot {
  totalRequests: number;
  mirroredRequests: number;
  notModifiedResponses: number;
  cacheHits: number;
  cacheStaleHits: number;
  cacheMisses: number;
  cacheHitRate: number;
  totalHtmlBytes: number;
  totalMarkdownBytes: number;
  totalTokensSaved: number;
  botBreakdown: Record<string, number>;
  topRoutes: Array<{ url: string; hits: number }>;
  recentCount: number;
}

export interface StatsCollector {
  record(event: Omit<TelemetryEvent, 'timestamp'> & { timestamp?: number }): void;
  snapshot(): TelemetrySnapshot;
  recentEvents(limit?: number): TelemetryEvent[];
  reset(): void;
}

/**
 * Lightweight in-memory ring-buffer telemetry collector tracking bot breakdown,
 * cache hit ratio, total tokens saved, and top mirrored routes.
 */
export function createStatsCollector(maxEvents = 500): StatsCollector {
  const cap = Math.max(10, maxEvents);
  const events: TelemetryEvent[] = [];
  const botCounts = new Map<string, number>();
  const routeCounts = new Map<string, number>();

  let totalRequests = 0;
  let mirroredRequests = 0;
  let notModifiedResponses = 0;
  let cacheHits = 0;
  let cacheStaleHits = 0;
  let cacheMisses = 0;
  let totalHtmlBytes = 0;
  let totalMarkdownBytes = 0;
  let totalTokensSaved = 0;

  return {
    record(input) {
      const event: TelemetryEvent = {
        ...input,
        timestamp: input.timestamp ?? Date.now(),
      };

      totalRequests++;
      if (event.matched) {
        mirroredRequests++;
        const bucket = event.agent || event.reason || 'unknown';
        botCounts.set(bucket, (botCounts.get(bucket) ?? 0) + 1);
        routeCounts.set(event.url, (routeCounts.get(event.url) ?? 0) + 1);
      }
      if (event.notModified) notModifiedResponses++;
      if (event.cacheStatus === 'hit') cacheHits++;
      else if (event.cacheStatus === 'stale') cacheStaleHits++;
      else if (event.cacheStatus === 'miss') cacheMisses++;

      if (event.htmlBytes) totalHtmlBytes += event.htmlBytes;
      if (event.markdownBytes) totalMarkdownBytes += event.markdownBytes;
      if (event.tokensSaved && event.tokensSaved > 0) totalTokensSaved += event.tokensSaved;

      events.push(event);
      if (events.length > cap) {
        events.shift();
      }
    },

    snapshot() {
      const cacheTotal = cacheHits + cacheStaleHits + cacheMisses;
      const cacheHitRate =
        cacheTotal > 0
          ? Number((((cacheHits + cacheStaleHits) / cacheTotal) * 100).toFixed(1))
          : 0;

      const botBreakdown: Record<string, number> = {};
      for (const [k, v] of botCounts) botBreakdown[k] = v;

      const topRoutes = Array.from(routeCounts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 10)
        .map(([url, hits]) => ({ url, hits }));

      return {
        totalRequests,
        mirroredRequests,
        notModifiedResponses,
        cacheHits,
        cacheStaleHits,
        cacheMisses,
        cacheHitRate,
        totalHtmlBytes,
        totalMarkdownBytes,
        totalTokensSaved,
        botBreakdown,
        topRoutes,
        recentCount: events.length,
      };
    },

    recentEvents(limit = 50) {
      return events.slice(-Math.max(1, limit)).reverse();
    },

    reset() {
      events.length = 0;
      botCounts.clear();
      routeCounts.clear();
      totalRequests = 0;
      mirroredRequests = 0;
      notModifiedResponses = 0;
      cacheHits = 0;
      cacheStaleHits = 0;
      cacheMisses = 0;
      totalHtmlBytes = 0;
      totalMarkdownBytes = 0;
      totalTokensSaved = 0;
    },
  };
}
