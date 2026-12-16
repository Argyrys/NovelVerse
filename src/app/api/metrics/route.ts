import { ok } from "@/server/api/http";
import { snapshotMetrics } from "@/server/observability/metrics";

export const dynamic = "force-dynamic";

/**
 * GET /api/metrics
 * Lightweight JSON metrics snapshot (per-process, resets on restart).
 * No secrets. Suitable for a basic dashboard/smoke check; not a Prometheus
 * exporter.
 */
export async function GET() {
  return ok({ metrics: snapshotMetrics() });
}
