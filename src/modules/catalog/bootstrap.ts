/**
 * First-run catalog bootstrap.
 *
 * A freshly deployed database is empty (no genres, no novels), which makes
 * the site look broken. When running on Render (`RENDER=true`) and the novel
 * table is empty, this seeds the taxonomy and imports a handful of popular
 * PUBLIC-DOMAIN books from Project Gutenberg through the Gutendex API.
 *
 * Safety:
 *  - opt-out with `BOOTSTRAP_CATALOG=false`, force with `BOOTSTRAP_CATALOG=true`;
 *  - only runs when there are zero novels, so it never touches a populated DB;
 *  - a module-level guard keeps concurrent cold starts from double-importing
 *    (Gutendex imports are also deduped per book id);
 *  - failures are logged, never fatal.
 */

import { prisma } from "@/server/db/prisma";
import { logger } from "@/server/observability/logger";
import { slugify } from "@/lib/slug";
import { GENRES, TAGS } from "@/modules/novels/taxonomy";
import {
  importCuratedGutenbergCatalog,
  syncGutendexCatalog,
  type ImportCatalogResult,
} from "@/modules/imports/gutendex";

let running = false;

export function catalogBootstrapEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.BOOTSTRAP_CATALOG === "false") return false;
  if (env.BOOTSTRAP_CATALOG === "true") return true;
  return env.RENDER === "true";
}

/** Upsert the default genre/tag taxonomy (idempotent). */
export async function ensureTaxonomy(): Promise<void> {
  for (const genre of GENRES) {
    await prisma.genre.upsert({
      where: { slug: slugify(genre.name) },
      update: { description: genre.description, color: genre.color },
      create: {
        name: genre.name,
        slug: slugify(genre.name),
        description: genre.description,
        color: genre.color,
      },
    });
  }
  for (const name of TAGS) {
    await prisma.tag.upsert({
      where: { slug: slugify(name) },
      update: {},
      create: { name, slug: slugify(name) },
    });
  }
}

export type BootstrapResult = {
  ran: boolean;
  imported: number;
  skipped: number;
  failed: number;
};

const IDLE: BootstrapResult = { ran: false, imported: 0, skipped: 0, failed: 0 };

export async function maybeBootstrapCatalog(env: NodeJS.ProcessEnv = process.env): Promise<BootstrapResult> {
  if (!catalogBootstrapEnabled(env) || running) return IDLE;
  running = true;

  try {
    if ((await prisma.novel.count()) > 0) return IDLE;

    await ensureTaxonomy();
    // Re-check after the taxonomy work: another instance may have started.
    if ((await prisma.novel.count()) > 0) return IDLE;

    const parsed = Number.parseInt(env.BOOTSTRAP_CATALOG_LIMIT ?? "12", 10);
    const limit = Number.isFinite(parsed) ? Math.min(Math.max(parsed, 1), 50) : 12;

    let result: ImportCatalogResult;
    try {
      result = await syncGutendexCatalog({ limit, maxChapters: 40, delayMs: 750 });
    } catch (err) {
      // Gutendex can be slow/unreachable from some hosts; fall through to
      // the direct gutenberg.org fallback instead of giving up.
      logger.warn("gutendex_bootstrap_failed", {
        error: err instanceof Error ? err.message : String(err),
      });
      result = { imported: 0, skipped: 0, failed: 0, novelIds: [] };
    }

    if (result.imported === 0 && result.skipped === 0) {
      const fallback = await importCuratedGutenbergCatalog({ limit, maxChapters: 40, delayMs: 750 });
      result = {
        imported: fallback.imported,
        skipped: fallback.skipped,
        failed: result.failed + fallback.failed,
        novelIds: fallback.novelIds,
      };
    }

    logger.info("catalog_bootstrap_complete", {
      imported: result.imported,
      skipped: result.skipped,
      failed: result.failed,
    });

    return { ran: true, imported: result.imported, skipped: result.skipped, failed: result.failed };
  } finally {
    running = false;
  }
}
