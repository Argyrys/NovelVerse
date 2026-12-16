/**
 * Next.js instrumentation hook.
 *
 * Runs once when the server process starts. On a fresh Render deployment the
 * catalog is empty, so we kick off the public-domain bootstrap in the
 * background: it must never block serving requests, and a failure (e.g.
 * Gutendex unreachable) must never crash the server.
 *
 * See src/modules/catalog/bootstrap.ts for the safety rules.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  // Don't import content while `next build` is prerendering pages.
  if (process.env.NEXT_PHASE === "phase-production-build") return;

  const { maybeBootstrapCatalog } = await import("@/modules/catalog/bootstrap");
  void maybeBootstrapCatalog().catch((error: unknown) => {
    console.warn(
      `[catalog-bootstrap] ${error instanceof Error ? error.message : String(error)}`,
    );
  });
}
