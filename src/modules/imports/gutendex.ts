/**
 * Gutendex (Project Gutenberg) import service.
 *
 * Public-domain only: Gutendex serves the Project Gutenberg catalog and its
 * plain-text books, so importing full text is legal (unlike fanfic sources,
 * which stay metadata-only unless rights are confirmed).
 *
 * Used by:
 *  - POST /api/admin/import/gutendex        (single book, admin)
 *  - POST /api/admin/import/gutendex/sync   (bulk, admin)
 *  - the first-run catalog bootstrap on Render (see catalog/bootstrap.ts)
 */

import { prisma } from "@/server/db/prisma";
import { ApiError } from "@/server/api/http";
import { logger } from "@/server/observability/logger";
import { slugify } from "@/lib/slug";
import {
  recomputeNovelStats,
  uniqueChapterSlug,
  uniqueNovelSlug,
} from "@/modules/novels/authoring";
import { enqueueNovelSync } from "@/server/queues/search-sync";
import type { FetchLike } from "@/integrations/sources/types";
import {
  countWords,
  matchGenres,
  pickTextUrl,
  plainTextToHtml,
  splitIntoChapters,
  stripGutenbergBoilerplate,
} from "./gutendex-text";

export * from "./gutendex-text";

export const GUTENDEX_BASE_URL = "https://gutendex.com";
const IMPORT_USER_AGENT = "NovelVerse/1.0 (+https://novelverse.app; public-domain import)";
const MAX_TEXT_BYTES = 20_000_000;

export type GutendexBook = {
  id: number;
  title: string;
  authors?: Array<{ name: string }>;
  summaries?: string[];
  subjects?: string[];
  bookshelves?: string[];
  languages?: string[];
  formats?: Record<string, string>;
  download_count?: number;
};

type GutendexListResponse = { count?: number; next?: string | null; results?: GutendexBook[] };

// ---------------------------------------------------------------------------
// Network
// ---------------------------------------------------------------------------

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchWithTimeout(url: string, fetchImpl: FetchLike, timeoutMs = 20_000): Promise<Response> {
  return fetchImpl(url, {
    headers: { "user-agent": IMPORT_USER_AGENT, accept: "*/*" },
    signal: AbortSignal.timeout(timeoutMs),
  });
}

export async function fetchGutendexBook(
  gutendexId: number,
  fetchImpl: FetchLike = fetch,
): Promise<GutendexBook> {
  const res = await fetchWithTimeout(`${GUTENDEX_BASE_URL}/books/${gutendexId}`, fetchImpl);
  if (res.status === 404) throw ApiError.notFound("Gutendex book not found.");
  if (!res.ok) throw new ApiError(502, "UPSTREAM_ERROR", `Gutendex request failed (${res.status}).`);
  return (await res.json()) as GutendexBook;
}

/** Most popular English books on Gutendex (public domain). */
export async function fetchGutendexPopularBooks(
  options: { page?: number; limit?: number; fetchImpl?: FetchLike } = {},
): Promise<GutendexBook[]> {
  const page = options.page ?? 1;
  const limit = options.limit ?? 32;
  const fetchImpl = options.fetchImpl ?? fetch;

  const load = async (sort: string | null): Promise<GutendexBook[]> => {
    const url = new URL(`${GUTENDEX_BASE_URL}/books`);
    url.searchParams.set("languages", "en");
    if (sort) url.searchParams.set("sort", sort);
    url.searchParams.set("page", String(page));

    const res = await fetchWithTimeout(url.toString(), fetchImpl);
    if (!res.ok) throw new ApiError(502, "UPSTREAM_ERROR", `Gutendex listing failed (${res.status}).`);
    const data = (await res.json()) as GutendexListResponse;
    return data.results ?? [];
  };

  let results: GutendexBook[];
  try {
    results = await load("popular");
  } catch {
    // Some Gutendex deployments reject the sort param; the default order is
    // still a usable catalog listing.
    results = await load(null);
  }

  return results.slice(0, limit);
}

// ---------------------------------------------------------------------------
// Persistence
// ---------------------------------------------------------------------------

export async function ensureGutendexSource() {
  return prisma.source.upsert({
    where: { key: "gutendex" },
    update: {},
    create: {
      key: "gutendex",
      name: "Gutendex (Project Gutenberg)",
      baseUrl: GUTENDEX_BASE_URL,
      adapter: "gutendex",
      status: "ACTIVE",
      enabled: true,
      attribution: "Project Gutenberg via Gutendex",
      rateLimitPerMinute: 30,
    },
  });
}

export type ImportGutendexBookOptions = {
  gutendexId: number;
  maxChapters?: number;
  ownerId?: string | null;
  userId?: string | null;
  fetchImpl?: FetchLike;
};

export type ImportGutendexBookResult = {
  novel: { id: string; slug: string; title: string };
  chaptersImported: number;
};

export async function importGutendexBook(
  options: ImportGutendexBookOptions,
): Promise<ImportGutendexBookResult> {
  const { gutendexId, maxChapters = 60, ownerId = null, userId = null, fetchImpl = fetch } = options;

  const source = await ensureGutendexSource();
  const existing = await prisma.sourceRecord.findUnique({
    where: { sourceId_externalId_kind: { sourceId: source.id, externalId: String(gutendexId), kind: "novel" } },
  });
  if (existing) throw ApiError.conflict("This Gutendex book has already been imported.");

  const book = await fetchGutendexBook(gutendexId, fetchImpl);
  const textUrl = pickTextUrl(book.formats);
  if (!textUrl) throw ApiError.badRequest("No plain-text format available for this book.");

  const textRes = await fetchWithTimeout(textUrl, fetchImpl, 30_000);
  if (!textRes.ok) {
    throw new ApiError(502, "UPSTREAM_ERROR", `Could not download book text (${textRes.status}).`);
  }
  const text = await textRes.text();
  if (text.length > MAX_TEXT_BYTES) throw ApiError.badRequest("Book text is too large to import.");

  const raw = stripGutenbergBoilerplate(text);
  if (raw.length < 500) throw ApiError.badRequest("Downloaded text is too small to import.");

  const chapters = splitIntoChapters(raw, maxChapters);
  if (chapters.length === 0) throw ApiError.badRequest("Could not split book into chapters.");

  const title = book.title.slice(0, 200);
  const slug = await uniqueNovelSlug(title);
  const language = (book.languages?.[0] ?? "en").slice(0, 12);
  const authorNames = (book.authors ?? []).map((author) => author.name).join(", ");
  const synopsis = (
    book.summaries?.[0] ??
    `Public-domain work by ${authorNames || "Unknown author"}, imported from Project Gutenberg (Gutendex #${book.id}).`
  ).slice(0, 2000);

  const knownGenres = await prisma.genre.findMany({ select: { id: true, slug: true } });
  const { genreIds, tags } = matchGenres(
    [...(book.subjects ?? []), ...(book.bookshelves ?? [])],
    knownGenres,
  );

  const chapterRows: Array<{
    number: number;
    title: string;
    slug: string;
    content: string;
    wordCount: number;
  }> = [];
  for (let i = 0; i < chapters.length; i++) {
    const chapter = chapters[i];
    chapterRows.push({
      number: i + 1,
      title: chapter.title.slice(0, 200),
      slug: await uniqueChapterSlug(`${title}-${chapter.title}-${i + 1}`),
      content: plainTextToHtml(chapter.content),
      wordCount: countWords(chapter.content),
    });
  }

  const now = new Date();
  const novel = await prisma.$transaction(
    async (tx) => {
      const created = await tx.novel.create({
        data: {
          title,
          slug,
          synopsis,
          description: `Source: Project Gutenberg (Gutendex #${book.id}). Public domain. Authors: ${authorNames || "Unknown"}.`,
          language,
          origin: "AUTHORIZED_IMPORT",
          status: "ONGOING",
          visibility: "PUBLIC",
          publishedAt: now,
          ownerId,
          genres:
            genreIds.length > 0
              ? { create: genreIds.map((id) => ({ genre: { connect: { id } } })) }
              : undefined,
          tags:
            tags.length > 0
              ? {
                  create: tags.map((name) => ({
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

      await tx.chapter.createMany({
        data: chapterRows.map((chapter) => ({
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

      await tx.sourceRecord.create({
        data: {
          sourceId: source.id,
          externalId: String(book.id),
          kind: "novel",
          payload: {
            title: book.title,
            authors: book.authors,
            gutendexId: book.id,
            subjects: (book.subjects ?? []).slice(0, 20),
          },
        },
      });

      await tx.importRecord.create({
        data: {
          sourceId: source.id,
          novelId: created.id,
          userId,
          type: "CONTENT",
          status: "COMPLETED",
          // Project Gutenberg texts are public domain.
          rightsConfirmed: true,
          stats: { chaptersImported: chapterRows.length, gutendexId: book.id },
        },
      });

      return created;
    },
    { timeout: 60_000, maxWait: 10_000 },
  );

  await recomputeNovelStats(novel.id);
  void enqueueNovelSync(novel.id).catch(() => undefined);

  return {
    novel: { id: novel.id, slug: novel.slug, title: novel.title },
    chaptersImported: chapterRows.length,
  };
}

export type SyncGutendexOptions = {
  limit?: number;
  maxChapters?: number;
  ownerId?: string | null;
  userId?: string | null;
  fetchImpl?: FetchLike;
  delayMs?: number;
};

export type SyncGutendexResult = {
  imported: number;
  skipped: number;
  failed: number;
  novelIds: string[];
};

/** Import up to `limit` popular public-domain books, tolerating failures. */
export async function syncGutendexCatalog(
  options: SyncGutendexOptions = {},
): Promise<SyncGutendexResult> {
  const limit = Math.min(Math.max(options.limit ?? 12, 1), 50);
  const delayMs = options.delayMs ?? 500;

  const books = (
    await fetchGutendexPopularBooks({ limit: limit * 2, fetchImpl: options.fetchImpl })
  ).filter((book) => pickTextUrl(book.formats));

  const result: SyncGutendexResult = { imported: 0, skipped: 0, failed: 0, novelIds: [] };

  for (const book of books) {
    if (result.imported + result.skipped >= limit) break;

    try {
      const imported = await importGutendexBook({
        gutendexId: book.id,
        maxChapters: options.maxChapters ?? 40,
        ownerId: options.ownerId ?? null,
        userId: options.userId ?? null,
        fetchImpl: options.fetchImpl,
      });
      result.imported += 1;
      result.novelIds.push(imported.novel.id);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        result.skipped += 1;
      } else {
        result.failed += 1;
        logger.warn("gutendex_import_failed", {
          gutendexId: book.id,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    if (delayMs > 0) await sleep(delayMs);
  }

  return result;
}
