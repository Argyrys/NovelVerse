/**
 * Minimal in-process counters (Phase 9).
 *
 * These reset on process restart and are per-instance (not aggregated across
 * replicas). They exist so /api/metrics exposes honest, scrapeable numbers
 * without bringing in a metrics backend. When the platform adds real
 * observability, replace this with an OTel/Prom metrics exporter.
 */

type Counters = {
  httpErrorsTotal: number;
  httpRateLimitedTotal: number;
  searchSyncEnqueuedTotal: number;
  searchSyncFallbackTotal: number;
  uploadsPresignedTotal: number;
  uploadsProxyTotal: number;
};

const counters: Counters = {
  httpErrorsTotal: 0,
  httpRateLimitedTotal: 0,
  searchSyncEnqueuedTotal: 0,
  searchSyncFallbackTotal: 0,
  uploadsPresignedTotal: 0,
  uploadsProxyTotal: 0,
};

export function inc(name: keyof Counters, by = 1): void {
  counters[name] += by;
}

export function snapshotMetrics() {
  return {
    ...counters,
    uptimeSeconds: Math.round(process.uptime()),
    memoryRssMb: Math.round(process.memoryUsage.rss() / 1024 / 1024),
    nodeVersion: process.version,
    capturedAt: new Date().toISOString(),
  };
}
