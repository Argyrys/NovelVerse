/**
 * Import a fanfic from an external source (MTL and future adapters).
 *
 * Flow:
 *  1. allowlist the URL, register the Source row on first use;
 *  2. check capabilities + rights (metadata is always safe, chapter text is
 *     only stored with FULL_TEXT and an explicit rights confirmation);
 *  3. fetch + parse the novel page through the adapter (metadata + chapter
 *     list, no chapter text yet);
 *  4. refuse duplicates (SourceRecord is unique per source/external id);
 *  5. optionally fetch chapter text, then persist everything atomically:
 *     Novel (+ genres/tags), Chapters, SourceRecord, NovelSource,
 *     ImportRecord, ContentRight and an AuditLog entry.
 *
 * The import never takes ownership of third-party work (`ownerId` stays
 * null) and always keeps a link + attribution back to the source.
 */

import { createHash } from "node:crypto";
import { Prisma, type Novel } from "@prisma/client";
import { prisma } from "@/server/db/prisma";
import { ApiError } from "@/server/api/http";
import { rateLimitShared } from "@/server/api/rate-limit";
import { logger } from "@/server/observability/logger";
import { slugify } from "@/lib/slug";
import { countWordsFromHtml, normalizeRichText } from "@/modules/novels/content";
import { recomputeNovelStats, uniqueChapterSlug, uniqueNovelSlug } from "@/modules/novels/authoring";
import { enqueueNovelSync } from "@/server/queues/search-sync";
import type { CurrentUser } from "@/modules/auth/session";
import { SourceError } from "@/integrations/sources/types";
import type { FetchLike, SourceAdapter } from "@/integrations/sources/types";
import {
  buildNovelDescription,
  buildSynopsis,
  clampText,
  detectAdult,
  detectOriginalLanguage,
  mapSourceStatus,
  partitionTaxonomy,
  uniqueBySlug,
} from "./mapping";
import { decideImport, grantedCapabilities, type ImportRequest } from "./rights";

const MAX_CHAPTER_CHARS = 1_000_000;
const REGISTRATION_NOTE = "Auto-granted when the source was first registered by an administrator.";

export type ImportFromSourceInput = {
  adapter: SourceAdapter;
  url: string;
  user: CurrentUser;
  importContent?: boolean;
  rightsConfirmed?: boolean;
  maxChapters?: number;
  /** Injectable for tests / alternate runtimes. */
  fetchImpl?: FetchLike;
  /** Politeness delay between chapter fetches. */
  delayMs?: number;
};

export type ImportFromSourceResult = {
  novel: { id: string; slug: string; title: string; origin: Novel["origin"] };
  source: { key: string; name: string };
  mode: ImportRequest;
  chaptersFound: number;
  chaptersImported: number;
  chaptersFailed: number;
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function hashString(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function httpUrlOrNull(raw: string | null): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

function asApiError(err: unknown): unknown {
  if (err instanceof SourceError) return new ApiError(err.httpStatus, err.code, err.message);
  return err;
}

/**
 * Fetch (or create) the Source row. First registration grants only the
 * metadata capabilities; FULL_TEXT is never auto-granted.
 */
async function ensureSource(adapter: SourceAdapter, userId: string) {
  const existing = await prisma.source.findUnique({
    where: { key: adapter.key },
    include: { permissions: true },
  });
  if (existing) return existing;

  const now = new Date();
  try {
    return await prisma.source.create({
      data: {
        key: adapter.key,
        name: adapter.name,
        baseUrl: adapter.baseUrl,
        adapter: adapter.key,
        status: "UNVERIFIED",
        enabled: true,
        attribution: adapter.attribution,
        rateLimitPerMinute: adapter.rateLimitPerMinute,
        lastCheckedAt: now,
        permissions: {
          create: [
            { capability: "METADATA", granted: true, grantedBy: userId, grantedAt: now, notes: REGISTRATION_NOTE },
            { capability: "CHAPTER_LISTING", granted: true, grantedBy: userId, grantedAt: now, notes: REGISTRATION_NOTE },
          ],
        },
      },
      include: { permissions: true },
    });
  } catch (err) {
    // Concurrent first imports race on the unique key; the loser re-reads.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      const source = await prisma.source.findUnique({
        where: { key: adapter.key },
        include: { permissions: true },
      });
      if (source) return source;
    }
    throw err;
  }
}

type PreparedChapter = { number: number; title: string; slug: string; content: string; wordCount: number };

export async function importFromSource(input: ImportFromSourceInput): Promise<ImportFromSourceResult> {
  const { adapter, user } = input;
  const maxChapters = Math.min(Math.max(input.maxChapters ?? 30, 1), 200);

  let target: URL;
  try {
    target = new URL(input.url);
  } catch {
    throw ApiError.badRequest("The source URL is invalid.");
  }
  if (!adapter.supports(target)) {
    throw ApiError.badRequest(`That URL is not a ${adapter.name} link.`);
  }

  const source = await ensureSource(adapter, user.id);
  if (!source.enabled || source.status === "DISABLED") {
    throw ApiError.forbidden(`The ${source.name} source is disabled.`);
  }

  const limit = await rateLimitShared(`source:${source.key}:import`, source.rateLimitPerMinute, 60_000);
  if (!limit.allowed) {
    throw ApiError.tooMany(`The ${source.name} source is rate limited. Try again shortly.`, limit.retryAfterSeconds);
  }

  const requested: ImportRequest = input.importContent ? "content" : "chapter_list";
  const decision = decideImport({
    requested,
    granted: grantedCapabilities(source.permissions),
    rightsConfirmed: input.rightsConfirmed,
  });
  if (!decision.allowed) {
    throw new ApiError(403, decision.code, decision.message);
  }

  const fetchCtx = {
    fetch: input.fetchImpl ?? fetch,
    userAgent: process.env.SOURCE_USER_AGENT?.trim() || process.env.MTL_USER_AGENT?.trim() || undefined,
    timeoutMs: 20_000,
  };

  let bundle;
  try {
    bundle = await adapter.fetchNovel(target, fetchCtx);
  } catch (err) {
    throw asApiError(err);
  }
  const metadata = bundle.metadata;

  // Dedupe before doing any more network work.
  const alreadyKnown = await prisma.sourceRecord.findUnique({
    where: { sourceId_externalId_kind: { sourceId: source.id, externalId: metadata.externalId, kind: "novel" } },
  });
  if (alreadyKnown) {
    const link = await prisma.novelSource.findUnique({
      where: { sourceId_sourceNovelId: { sourceId: source.id, sourceNovelId: metadata.externalId } },
      include: { novel: { select: { id: true, slug: true, title: true } } },
    });
    throw ApiError.conflict("This work has already been imported from the source.", {
      novel: link?.novel ?? null,
    });
  }

  const chapterRefs = bundle.chapters.slice(0, maxChapters);
  if (input.importContent && chapterRefs.length === 0) {
    throw ApiError.badRequest("No chapters were found on the source page.");
  }

  // --- Optional chapter text (network before the transaction) ---------------
  const prepared: PreparedChapter[] = [];
  let chaptersFailed = 0;

  if (input.importContent) {
    const delayMs =
      input.delayMs ??
      Number(process.env.SOURCE_FETCH_DELAY_MS ?? process.env.MTL_FETCH_DELAY_MS ?? 1000);
    const novelSlug = slugify(metadata.title);

    for (let index = 0; index < chapterRefs.length; index++) {
      if (index > 0 && delayMs > 0) await sleep(delayMs);
      const ref = chapterRefs[index];

      try {
        const chapter = await adapter.fetchChapter(ref, fetchCtx);
        const raw = chapter.content.slice(0, MAX_CHAPTER_CHARS);
        const content = normalizeRichText(raw);
        if (!content) throw new Error("empty chapter content");

        const number = prepared.length + 1;
        const title = clampText(chapter.title || ref.title || `Chapter ${number}`, 200);
        prepared.push({
          number,
          title,
          slug: await uniqueChapterSlug(`${novelSlug}-${number}-${title}`),
          content,
          wordCount: countWordsFromHtml(content),
        });
      } catch (err) {
        chaptersFailed += 1;
        logger.warn("source_chapter_fetch_failed", {
          source: source.key,
          url: ref.url,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    if (prepared.length === 0) {
      throw new ApiError(502, "SOURCE_FETCH_FAILED", "Could not fetch any chapter text from the source.");
    }
  }

  // --- Prepare catalog records ----------------------------------------------
  const knownGenres = await prisma.genre.findMany({ select: { id: true, slug: true } });
  const knownGenreSlugs = new Set(knownGenres.map((genre) => genre.slug));
  const taxonomy = partitionTaxonomy([...metadata.genres, ...metadata.tags], knownGenreSlugs);
  const genreRows = knownGenres.filter((genre) =>
    taxonomy.genres.some((name) => slugify(name) === genre.slug),
  );
  const tagNames = uniqueBySlug(taxonomy.tags);

  const title = clampText(metadata.title || "Untitled fanfic", 200);
  const slug = await uniqueNovelSlug(title);
  const storedChapterText = prepared.length > 0;
  const origin = storedChapterText ? "AUTHORIZED_IMPORT" : "EXTERNAL_REFERENCE";
  const now = new Date();

  const description = buildNovelDescription({
    sourceName: source.name,
    sourceUrl: metadata.url,
    author: metadata.author,
    attribution: metadata.attribution,
    storedChapterText,
  });

  const importType = storedChapterText ? "CONTENT" : chapterRefs.length > 0 ? "CHAPTER_LIST" : "METADATA_ONLY";
  const permissionKey = storedChapterText
    ? "full_text:rights_confirmed"
    : chapterRefs.length > 0
      ? "metadata:chapter_listing"
      : "metadata";

  let novel: Novel;
  try {
    novel = await prisma.$transaction(
      async (tx) => {
        const created = await tx.novel.create({
          data: {
            title,
            slug,
            altTitle: metadata.altTitle ? clampText(metadata.altTitle, 200) : null,
            synopsis: buildSynopsis({ synopsis: metadata.synopsis, sourceName: source.name, author: metadata.author }),
            description,
            coverUrl: httpUrlOrNull(metadata.coverUrl),
            origin,
            status: mapSourceStatus(metadata.status),
            visibility: "PUBLIC",
            language: metadata.language ?? "en",
            originalLanguage: detectOriginalLanguage([...metadata.genres, ...metadata.tags]),
            isAdult: detectAdult([...metadata.genres, ...metadata.tags, title]),
            sourceUrl: metadata.url,
            publishedAt: now,
            genres:
              genreRows.length > 0
                ? { create: genreRows.map((genre) => ({ genre: { connect: { id: genre.id } } })) }
                : undefined,
            tags:
              tagNames.length > 0
                ? {
                    create: tagNames.map((name) => ({
                      tag: {
                        connectOrCreate: {
                          where: { slug: slugify(name) },
                          create: { name, slug: slugify(name) },
                        },
                      },
                    })),
                  }
                : undefined,
          },
        });

        if (prepared.length > 0) {
          await tx.chapter.createMany({
            data: prepared.map((chapter) => ({
              novelId: created.id,
              number: chapter.number,
              title: chapter.title,
              slug: chapter.slug,
              content: chapter.content,
              wordCount: chapter.wordCount,
              status: "PUBLISHED",
              publishedAt: now,
            })),
          });
        }

        const metadataPayload = {
          adapter: adapter.key,
          title,
          author: metadata.author,
          synopsis: metadata.synopsis,
          status: metadata.status,
          language: metadata.language,
          coverUrl: metadata.coverUrl,
          genres: metadata.genres,
          tags: metadata.tags,
          chapterCount: chapterRefs.length,
          url: metadata.url,
          machineTranslated: true,
        };

        await tx.sourceRecord.create({
          data: {
            sourceId: source.id,
            externalId: metadata.externalId,
            kind: "novel",
            payload: metadataPayload,
            contentHash: hashString(JSON.stringify(metadataPayload)),
          },
        });

        if (chapterRefs.length > 0) {
          await tx.sourceRecord.create({
            data: {
              sourceId: source.id,
              externalId: metadata.externalId,
              kind: "chapter_list",
              payload: chapterRefs.map((ref) => ({ url: ref.url, title: ref.title, number: ref.number })),
              contentHash: hashString(chapterRefs.map((ref) => ref.url).join("\n")),
            },
          });
        }

        await tx.novelSource.create({
          data: {
            novelId: created.id,
            sourceId: source.id,
            sourceNovelId: metadata.externalId,
            sourceUrl: metadata.url,
            attribution: metadata.attribution,
            permissionKey,
            lastSyncedAt: now,
          },
        });

        await tx.importRecord.create({
          data: {
            sourceId: source.id,
            novelId: created.id,
            userId: user.id,
            type: importType,
            status: "COMPLETED",
            rightsConfirmed: storedChapterText && Boolean(input.rightsConfirmed),
            stats: {
              adapter: adapter.key,
              url: metadata.url,
              chaptersFound: chapterRefs.length,
              chaptersImported: prepared.length,
              chaptersFailed,
              machineTranslated: true,
            },
          },
        });

        if (storedChapterText) {
          await tx.contentRight.create({
            data: {
              novelId: created.id,
              holder: metadata.author ?? adapter.name,
              type: "SOURCE_PERMISSION",
              scope: "digital",
              notes: `Rights attested by ${user.email} at import time. Source: ${metadata.url}`,
              verifiedAt: now,
            },
          });
        }

        await tx.auditLog.create({
          data: {
            actorId: user.id,
            action: "SOURCE_IMPORT",
            targetType: "Novel",
            targetId: created.id,
            metadata: {
              source: adapter.key,
              url: metadata.url,
              mode: importType,
              chaptersImported: prepared.length,
            },
          },
        });

        return created;
      },
      { timeout: 60_000, maxWait: 10_000 },
    );
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      throw ApiError.conflict("This work was imported concurrently. Refresh and try again.");
    }
    throw err;
  }

  await prisma.source.update({
    where: { id: source.id },
    data: { lastSyncAt: now, lastCheckedAt: now },
  });

  await recomputeNovelStats(novel.id);
  void enqueueNovelSync(novel.id).catch(() => undefined);

  return {
    novel: { id: novel.id, slug: novel.slug, title: novel.title, origin: novel.origin },
    source: { key: source.key, name: source.name },
    mode: decision.mode,
    chaptersFound: chapterRefs.length,
    chaptersImported: prepared.length,
    chaptersFailed,
  };
}
