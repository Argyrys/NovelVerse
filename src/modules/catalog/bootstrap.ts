/**
 * First-run catalog bootstrap.
 *
 * A freshly deployed database is empty, which makes the site look broken.
 * When running on Render (`RENDER=true`) this tops the catalog up to
 * `BOOTSTRAP_CATALOG_TARGET` (default 520) in the background:
 *
 *  1. AO3 metadata sync → fanfic entries (EXTERNAL_REFERENCE: metadata,
 *     attribution and a link; never fanfic text). This is the main content.
 *  2. Public-domain classics (Project Gutenberg) only when the catalog is
 *     still empty, so the site always has something readable.
 *
 * It is resumable and idempotent: SourceRecord dedupes every imported work,
 * and each boot continues toward the target until it is reached.
 *
 * Safety:
 *  - opt-out with `BOOTSTRAP_CATALOG=false`, force with `BOOTSTRAP_CATALOG=true`;
 *  - a module-level guard stops concurrent runs in one process;
 *  - failures are logged, never fatal.
 */

import { prisma } from "@/server/db/prisma";
import { logger } from "@/server/observability/logger";
import { slugify } from "@/lib/slug";
import { GENRES, TAGS } from "@/modules/novels/taxonomy";
import { syncAo3Catalog } from "@/modules/imports/ao3-catalog";
import { syncFictionLiveCatalog } from "@/modules/imports/fictionlive-catalog";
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

/** Catalog size the bootstrap aims for (default 520: "more than 500"). */
export function catalogTarget(env: NodeJS.ProcessEnv = process.env): number {
  const raw = Number.parseInt(env.BOOTSTRAP_CATALOG_TARGET ?? "520", 10);
  return Number.isFinite(raw) && raw > 0 ? raw : 520;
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
    const target = catalogTarget(env);
    const before = await prisma.novel.count();
    if (before >= target) return IDLE;

    await ensureTaxonomy();

    // 1) Fanfic metadata (AO3) — the main catalog content.
    let ao3 = { imported: 0, skipped: 0, failed: 0 };
    try {
      const delay = Number.parseInt(env.AO3_FETCH_DELAY_MS ?? "15000", 10);
      const maxPages = Number.parseInt(env.AO3_CATALOG_MAX_PAGES ?? "40", 10);
      const result = await syncAo3Catalog({
        targetCount: target,
        existingCount: before,
        delayMs: Number.isFinite(delay) ? delay : 15_000,
        maxPages: Number.isFinite(maxPages) ? maxPages : 40,
      });
      ao3 = { imported: result.imported, skipped: result.skipped, failed: result.failed };
    } catch (err) {
      logger.warn("ao3_bootstrap_failed", {
        error: err instanceof Error ? err.message : String(err),
      });
    }

    // 2) Fiction.live metadata when AO3 could not reach the target.
    let fictionLive = { imported: 0, skipped: 0, failed: 0 };
    if ((await prisma.novel.count()) < target) {
      try {
        const result = await syncFictionLiveCatalog({
          targetCount: target,
          existingCount: await prisma.novel.count(),
        });
        fictionLive = { imported: result.imported, skipped: result.skipped, failed: result.failed };
      } catch (err) {
        logger.warn("fictionlive_bootstrap_failed", {
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    // 3) Public-domain classics, only while the catalog is still empty.
    let publicDomain: ImportCatalogResult = { imported: 0, skipped: 0, failed: 0, novelIds: [] };
    if ((await prisma.novel.count()) === 0) {
      try {
        publicDomain = await syncGutendexCatalog({ limit: 12, maxChapters: 40, delayMs: 750 });
      } catch (err) {
        logger.warn("gutendex_bootstrap_failed", {
          error: err instanceof Error ? err.message : String(err),
        });
      }
      if (publicDomain.imported === 0 && publicDomain.skipped === 0) {
        const fallback = await importCuratedGutenbergCatalog({ limit: 12, maxChapters: 40, delayMs: 750 });
        publicDomain = {
          imported: fallback.imported,
          skipped: fallback.skipped,
          failed: publicDomain.failed + fallback.failed,
          novelIds: fallback.novelIds,
        };
      }
    }

    logger.info("catalog_bootstrap_complete", {
      ao3Imported: ao3.imported,
      ao3Skipped: ao3.skipped,
      ao3Failed: ao3.failed,
      fictionLiveImported: fictionLive.imported,
      fictionLiveSkipped: fictionLive.skipped,
      fictionLiveFailed: fictionLive.failed,
      publicDomainImported: publicDomain.imported,
      publicDomainSkipped: publicDomain.skipped,
      publicDomainFailed: publicDomain.failed,
    });

    return {
      ran: true,
      imported: ao3.imported + fictionLive.imported + publicDomain.imported,
      skipped: ao3.skipped + fictionLive.skipped + publicDomain.skipped,
      failed: ao3.failed + fictionLive.failed + publicDomain.failed,
    };
  } finally {
    running = false;
  }
}
