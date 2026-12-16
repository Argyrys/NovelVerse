import { prisma } from "@/server/db/prisma";
import type { Prisma, NovelStatus, NovelOrigin, UserRole } from "@prisma/client";
import { paginationMeta, type PaginationMeta } from "@/server/api/http";
import {
  novelCardInclude,
  novelDetailInclude,
  toChapterSummary,
  toNovelCard,
  toNovelDetail,
} from "./mappers";
import type {
  ChapterSummaryDTO,
  GenreDTO,
  NovelCardDTO,
  NovelDetailDTO,
  NovelListResult,
} from "./types";

/**
 * Catalog query service.
 *
 * All reads go through this module so visibility rules (soft deletion,
 * `visibility`, ownership) are applied consistently instead of being
 * re-implemented per page.
 */

export type NovelSort = "TRENDING" | "LATEST" | "POPULAR" | "RATING" | "NEWEST" | "WORDS";

export const NOVEL_SORTS: NovelSort[] = ["TRENDING", "LATEST", "POPULAR", "RATING", "NEWEST", "WORDS"];

const SORT_ORDER: Record<NovelSort, Prisma.NovelOrderByWithRelationInput[]> = {
  TRENDING: [{ trendingScore: "desc" }, { ratingAvg: "desc" }],
  // Postgres defaults to NULLS FIRST on DESC, which would surface novels
  // that were never updated at the top of "Recently updated".
  LATEST: [
    { lastChapterAt: { sort: "desc", nulls: "last" } },
    { publishedAt: { sort: "desc", nulls: "last" } },
  ],
  POPULAR: [{ viewCount: "desc" }],
  RATING: [{ ratingAvg: "desc" }, { ratingCount: "desc" }],
  NEWEST: [{ createdAt: "desc" }],
  WORDS: [{ wordCount: "desc" }],
};

export type NovelListParams = {
  q?: string;
  genre?: string;
  tag?: string;
  status?: NovelStatus;
  origin?: NovelOrigin;
  language?: string;
  sort?: NovelSort;
  page?: number;
  pageSize?: number;
  /** Staff/owner view: include drafts, unlisted and private novels. */
  includeUnpublished?: boolean;
  ownerId?: string;
};

export type WhereContext = { viewerId?: string; viewerRole?: UserRole };

function buildNovelWhere(params: NovelListParams, ctx: WhereContext = {}): Prisma.NovelWhereInput {
  const where: Prisma.NovelWhereInput = { deletedAt: null };

  if (!params.includeUnpublished) {
    where.visibility = "PUBLIC";
    where.status = { not: "DRAFT" };
  } else if (ctx.viewerId) {
    // Owners see their own unpublished work; staff see everything.
    const isStaff = ctx.viewerRole === "ADMIN" || ctx.viewerRole === "MODERATOR";
    where.OR = isStaff
      ? [{}]
      : [{ ownerId: params.ownerId ?? ctx.viewerId }, { visibility: "PUBLIC", status: { not: "DRAFT" } }];
  }

  if (params.q) {
    const q = params.q.trim();
    if (q.length > 0) {
      const andConditions: Prisma.NovelWhereInput[] = Array.isArray(where.AND) ? where.AND : [];
      andConditions.push({
        OR: [
          { title: { contains: q, mode: "insensitive" } },
          { altTitle: { contains: q, mode: "insensitive" } },
          { synopsis: { contains: q, mode: "insensitive" } },
          { owner: { is: { penName: { contains: q, mode: "insensitive" } } } },
        ],
      });
      where.AND = andConditions;
    }
  }

  if (params.genre) where.genres = { some: { genre: { slug: params.genre } } };
  if (params.tag) where.tags = { some: { tag: { slug: params.tag } } };
  if (params.status) where.status = params.status;
  if (params.origin) where.origin = params.origin;
  if (params.language) where.language = params.language;
  if (params.ownerId) where.ownerId = params.ownerId;

  return where;
}

export async function listNovels(
  params: NovelListParams = {},
  ctx: WhereContext = {},
): Promise<NovelListResult> {
  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.min(60, Math.max(1, params.pageSize ?? 24));
  const where = buildNovelWhere(params, ctx);
  const orderBy = SORT_ORDER[params.sort ?? "TRENDING"];

  const [total, records] = await prisma.$transaction([
    prisma.novel.count({ where }),
    prisma.novel.findMany({
      where,
      include: novelCardInclude,
      orderBy,
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  return { items: records.map(toNovelCard), meta: paginationMeta(page, pageSize, total) };
}

export async function getNovelBySlug(
  slug: string,
  ctx: WhereContext & { includeUnpublished?: boolean } = {},
): Promise<NovelDetailDTO | null> {
  const where: Prisma.NovelWhereInput = { slug, deletedAt: null };

  if (!ctx.includeUnpublished) {
    where.visibility = "PUBLIC";
    where.status = { not: "DRAFT" };
  }

  const record = await prisma.novel.findFirst({ where, include: novelDetailInclude });
  if (!record) return null;

  const detail = toNovelDetail(record);

  if (ctx.viewerId) {
    const bookmark = await prisma.bookmark.findUnique({
      where: { userId_novelId: { userId: ctx.viewerId, novelId: record.id } },
      select: { id: true },
    });
    detail.isBookmarked = !!bookmark;
  }

  return detail;
}

export async function getNovelById(id: string, ctx: WhereContext = {}): Promise<NovelDetailDTO | null> {
  const novel = await prisma.novel.findUnique({ where: { id }, select: { slug: true } });
  if (!novel) return null;
  return getNovelBySlug(novel.slug, ctx);
}

export async function getChapterList(
  novelId: string,
  opts: { page?: number; pageSize?: number; includeUnpublished?: boolean; ownerId?: string } = {},
): Promise<{ items: ChapterSummaryDTO[]; meta: PaginationMeta }> {
  const page = Math.max(1, opts.page ?? 1);
  const pageSize = Math.min(200, Math.max(1, opts.pageSize ?? 50));

  const where: Prisma.ChapterWhereInput = { novelId, deletedAt: null };
  if (!opts.includeUnpublished) {
    where.status = "PUBLISHED";
  }

  const [total, records] = await prisma.$transaction([
    prisma.chapter.count({ where }),
    prisma.chapter.findMany({
      where,
      select: {
        id: true,
        number: true,
        title: true,
        volume: true,
        status: true,
        wordCount: true,
        publishedAt: true,
        scheduledAt: true,
      },
      orderBy: { number: "asc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  return { items: records.map(toChapterSummary), meta: paginationMeta(page, pageSize, total) };
}

// ---------------------------------------------------------------------------
// Taxonomy
// ---------------------------------------------------------------------------

export type GenreWithCount = GenreDTO & { description: string | null; novelCount: number };

let genreCache: { at: number; data: GenreWithCount[] } | null = null;
const GENRE_CACHE_MS = 60_000;

export async function listGenres(force = false): Promise<GenreWithCount[]> {
  if (!force && genreCache && Date.now() - genreCache.at < GENRE_CACHE_MS) {
    return genreCache.data;
  }

  const records = await prisma.genre.findMany({
    include: { _count: { select: { novels: true } } },
    orderBy: [{ order: "asc" }, { name: "asc" }],
  });

  const data = records.map((genre) => ({
    name: genre.name,
    slug: genre.slug,
    color: genre.color,
    description: genre.description,
    novelCount: genre._count.novels,
  }));

  genreCache = { at: Date.now(), data };
  return data;
}

export async function getGenreBySlug(slug: string) {
  return prisma.genre.findUnique({ where: { slug } });
}

// ---------------------------------------------------------------------------
// Homepage sections
// ---------------------------------------------------------------------------

export type HomeSections = {
  featured: NovelCardDTO | null;
  trending: NovelCardDTO[];
  popular: NovelCardDTO[];
  recentlyUpdated: NovelCardDTO[];
  recentlyCompleted: NovelCardDTO[];
  newOriginals: NovelCardDTO[];
  recommended: NovelCardDTO[];
  recentlyRead: Array<{ novel: NovelCardDTO; chapterId: string; percentage: number; updatedAt: Date }>;
  genres: GenreWithCount[];
  popularAuthors: Array<{
    id: string;
    penName: string;
    slug: string;
    avatarUrl: string | null;
    verified: boolean;
    novelCount: number;
    followerCount: number;
  }>;
};

async function cards(
  where: Prisma.NovelWhereInput,
  orderBy: Prisma.NovelOrderByWithRelationInput[],
  take: number,
): Promise<NovelCardDTO[]> {
  const records = await prisma.novel.findMany({
    where: { ...where, deletedAt: null, visibility: "PUBLIC", status: { not: "DRAFT" } },
    include: novelCardInclude,
    orderBy,
    take,
  });
  return records.map(toNovelCard);
}

export async function getHomeSections(userId?: string): Promise<HomeSections> {
  const base: Prisma.NovelWhereInput = {};

  const [featuredList, trending, popular, recentlyUpdated, recentlyCompleted, newOriginals, genres, authors, recentlyRead] =
    await Promise.all([
      cards(base, [{ trendingScore: "desc" }, { ratingAvg: "desc" }], 1),
      cards(base, [{ trendingScore: "desc" }], 12),
      cards(base, [{ viewCount: "desc" }], 12),
      cards(base, [{ lastChapterAt: { sort: "desc", nulls: "last" } }], 12),
      cards({ ...base, completedAt: { not: null } }, [{ completedAt: "desc" }], 6),
      cards({ ...base, origin: "ORIGINAL" }, [{ createdAt: "desc" }], 6),
      listGenres(),
      prisma.author.findMany({
        where: { deletedAt: null, novels: { some: { deletedAt: null, visibility: "PUBLIC" } } },
        orderBy: [{ followerCount: "desc" }],
        take: 6,
        include: { _count: { select: { novels: { where: { deletedAt: null, visibility: "PUBLIC" } } } } },
      }),
      userId
        ? prisma.readingProgress.findMany({
            where: { userId },
            orderBy: { updatedAt: "desc" },
            take: 6,
            include: { novel: { include: novelCardInclude } },
          })
        : Promise.resolve([]),
    ]);

  const recommended = await getRecommendations({ userId, limit: 12, excludeIds: recentlyRead.map((r) => r.novel.id) });

  return {
    featured: featuredList[0] ?? null,
    trending,
    popular,
    recentlyUpdated,
    recentlyCompleted,
    newOriginals,
    recommended,
    recentlyRead: recentlyRead
      .filter((entry) => entry.novel.deletedAt === null && entry.novel.visibility === "PUBLIC")
      .map((entry) => ({
        novel: toNovelCard(entry.novel),
        chapterId: entry.chapterId,
        percentage: entry.percentage,
        updatedAt: entry.updatedAt,
      })),
    genres,
    popularAuthors: authors.map((author) => ({
      id: author.id,
      penName: author.penName,
      slug: author.slug,
      avatarUrl: author.avatarUrl,
      verified: author.verified,
      novelCount: author._count.novels,
      followerCount: author.followerCount,
    })),
  };
}

// ---------------------------------------------------------------------------
// Rule-based recommendations.
//
// Phase 2 decision (ADR): keyword search moved to Meilisearch, but
// recommendations intentionally stay rule-based (genre affinity from the
// user's bookmarks/progress + global trending as the cold-start filler).
// Meilisearch has no native kNN / more-like-this query, so it would not
// improve on this algorithm; revisit when vector search lands.
// ---------------------------------------------------------------------------

export async function getRecommendations(
  opts: { userId?: string; limit?: number; excludeIds?: string[] } = {},
): Promise<NovelCardDTO[]> {
  const limit = opts.limit ?? 12;
  const excludeIds = opts.excludeIds ?? [];

  let preferredGenres: string[] = [];

  if (opts.userId) {
    const [bookmarks, progress] = await Promise.all([
      prisma.bookmark.findMany({
        where: { userId: opts.userId },
        take: 20,
        include: { novel: { include: { genres: true } } },
      }),
      prisma.readingProgress.findMany({
        where: { userId: opts.userId },
        take: 20,
        include: { novel: { include: { genres: true } } },
      }),
    ]);

    const counts = new Map<string, number>();
    for (const entry of [...bookmarks, ...progress]) {
      for (const genre of entry.novel.genres) {
        counts.set(genre.genreId, (counts.get(genre.genreId) ?? 0) + 1);
      }
    }
    preferredGenres = [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([id]) => id);
  }

  const where: Prisma.NovelWhereInput = {
    deletedAt: null,
    visibility: "PUBLIC",
    status: { not: "DRAFT" },
    ...(excludeIds.length ? { id: { notIn: excludeIds } } : {}),
  };

  const records = await prisma.novel.findMany({
    where: preferredGenres.length
      ? { ...where, genres: { some: { genreId: { in: preferredGenres } } } }
      : where,
    include: novelCardInclude,
    orderBy: [{ ratingAvg: "desc" }, { trendingScore: "desc" }],
    take: limit,
  });

  // Cold start / not enough matches: fill with the global trending list.
  if (records.length < limit) {
    const filler = await prisma.novel.findMany({
      where: {
        ...where,
        ...(records.length ? { id: { notIn: [...excludeIds, ...records.map((r) => r.id)] } } : {}),
      },
      include: novelCardInclude,
      orderBy: [{ trendingScore: "desc" }],
      take: limit - records.length,
    });
    records.push(...filler);
  }

  return records.map(toNovelCard);
}

// ---------------------------------------------------------------------------
// Similar novels (shared genres, weighted by rating)
// ---------------------------------------------------------------------------

export async function getSimilarNovelsForSlug(slug: string, limit = 6): Promise<NovelCardDTO[]> {
  const novel = await prisma.novel.findUnique({
    where: { slug },
    select: { id: true, genres: { select: { genreId: true } } },
  });
  if (!novel) return [];
  return getSimilarNovels(novel.id, novel.genres.map((entry) => entry.genreId), limit);
}

export async function getSimilarNovels(novelId: string, genreIds: string[], limit = 6): Promise<NovelCardDTO[]> {
  if (genreIds.length === 0) return [];

  const candidates = await prisma.novel.findMany({
    where: {
      id: { not: novelId },
      deletedAt: null,
      visibility: "PUBLIC",
      status: { not: "DRAFT" },
      genres: { some: { genreId: { in: genreIds } } },
    },
    include: { ...novelCardInclude, genres: { include: { genre: true } } },
    take: 60,
  });

  const scored = candidates
    .map((novel) => {
      const overlap = novel.genres.filter((g) => genreIds.includes(g.genreId)).length;
      return { novel, score: overlap * 10 + novel.ratingAvg + Math.min(2, novel.ratingCount / 50) };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);

  return scored.map(({ novel }) => toNovelCard(novel));
}

// ---------------------------------------------------------------------------
// Authors
// ---------------------------------------------------------------------------

export async function getAuthorBySlug(slug: string) {
  const author = await prisma.author.findFirst({
    where: { slug, deletedAt: null },
    include: {
      user: { select: { name: true, image: true } },
      _count: { select: { novels: { where: { deletedAt: null, visibility: "PUBLIC" } } } },
    },
  });
  if (!author) return null;

  return {
    id: author.id,
    penName: author.penName,
    slug: author.slug,
    bio: author.bio,
    avatarUrl: author.avatarUrl,
    bannerUrl: author.bannerUrl,
    website: author.website,
    verified: author.verified,
    followerCount: author.followerCount,
    novelCount: author._count.novels,
    joinedAt: author.createdAt,
  };
}

export async function getAuthorNovels(authorId: string, opts: { page?: number; pageSize?: number } = {}) {
  return listNovels(
    { ...opts, sort: "NEWEST", ownerId: authorId, includeUnpublished: false, pageSize: opts.pageSize ?? 24 },
    {},
  );
}
