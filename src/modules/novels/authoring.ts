import { prisma } from "@/server/db/prisma";
import { slugify, randomSlugSuffix } from "@/lib/slug";
import type { CurrentUser } from "@/modules/auth/session";
import type { Novel, NovelStatus, ChapterStatus } from "@prisma/client";

/**
 * Authoring helpers: author profile bootstrap, unique slugs, novel lookup
 * by id or slug, and ownership checks used by the studio APIs.
 */

/** Create (or fetch) the Author profile for a user. Idempotent. */
export async function ensureAuthorProfile(userId: string, penName: string) {
  const existing = await prisma.author.findUnique({ where: { userId } });
  if (existing) return existing;

  let slug = slugify(penName);
  while (await prisma.author.findUnique({ where: { slug } })) {
    slug = `${slug}-${randomSlugSuffix(4)}`;
  }
  return prisma.author.create({ data: { userId, penName, slug } });
}

/** True when the user may modify the novel (its owning author, or staff). */
export function isNovelOwner(user: CurrentUser | null, novel: Pick<Novel, "ownerId">) {
  if (!user || !novel.ownerId) return false;
  return user.id === novel.ownerId || user.authorId === novel.ownerId;
}

/** Find a non-deleted novel by UUID or slug. */
export async function findNovelByIdOrSlug(idOrSlug: string) {
  const uuid =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idOrSlug);
  return prisma.novel.findFirst({
    where: uuid ? { id: idOrSlug, deletedAt: null } : { slug: idOrSlug, deletedAt: null },
  });
}

/** Generate a novel slug that is unique across all novels. */
export async function uniqueNovelSlug(title: string) {
  let slug = slugify(title);
  while (await prisma.novel.findUnique({ where: { slug } })) {
    slug = `${slug}-${randomSlugSuffix(4)}`;
  }
  return slug;
}

/** Generate a chapter slug that is unique across all chapters. */
export async function uniqueChapterSlug(title: string) {
  let slug = slugify(title);
  while (await prisma.chapter.findFirst({ where: { slug } })) {
    slug = `${slug}-${randomSlugSuffix(4)}`;
  }
  return slug;
}

/** All novels owned by the author (any status), with their chapters. */
export async function listAuthorNovels(authorId: string) {
  return prisma.novel.findMany({
    where: { ownerId: authorId, deletedAt: null },
    include: { chapters: { where: { deletedAt: null }, orderBy: { number: "asc" } } },
    orderBy: { updatedAt: "desc" },
  });
}

/**
 * Apply status-transition bookkeeping for a novel record in place.
 * - DRAFT clears publishedAt.
 * - any other status stamps publishedAt once.
 * - COMPLETED also stamps completedAt; other statuses clear it.
 */
export function applyNovelStatus<T extends { status: NovelStatus; publishedAt: Date | null; completedAt: Date | null }>(
  record: T,
  status: NovelStatus,
) {
  if (status === "DRAFT") {
    record.publishedAt = null;
  } else if (record.publishedAt === null) {
    record.publishedAt = new Date();
  }
  record.completedAt = status === "COMPLETED" ? (record.completedAt ?? new Date()) : null;
}

/**
 * Apply status-transition bookkeeping for a chapter record in place.
 * PUBLISHED stamps publishedAt once; other statuses clear it.
 */
export function applyChapterStatus<T extends { status: ChapterStatus; publishedAt: Date | null }>(
  record: T,
  status: ChapterStatus,
) {
  if (status === "PUBLISHED") {
    if (record.publishedAt === null) record.publishedAt = new Date();
  } else {
    record.publishedAt = null;
  }
}

/**
 * Recompute denormalized chapter stats for a novel (published chapters only).
 * Keeps chapterCount/wordCount/lastChapterAt consistent after authoring.
 */
export async function recomputeNovelStats(novelId: string) {
  const [stats, latest] = await Promise.all([
    prisma.chapter.aggregate({
      where: { novelId, status: "PUBLISHED", deletedAt: null },
      _count: { _all: true },
      _sum: { wordCount: true },
    }),
    prisma.chapter.findFirst({
      where: { novelId, status: "PUBLISHED", deletedAt: null },
      orderBy: { publishedAt: "desc" },
      select: { publishedAt: true },
    }),
  ]);

  await prisma.novel.update({
    where: { id: novelId },
    data: {
      chapterCount: stats._count._all,
      wordCount: stats._sum.wordCount ?? 0,
      lastChapterAt: latest?.publishedAt ?? null,
    },
  });
}
