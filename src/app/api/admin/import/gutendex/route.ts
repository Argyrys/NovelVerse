import { z } from "zod";
import { handleApiError, ok, parseBody, ApiError } from "@/server/api/http";
import { enforceRateLimit } from "@/server/api/rate-limit";
import { requirePermission } from "@/modules/auth/session";
import { prisma } from "@/server/db/prisma";
import { ensureAuthorProfile, uniqueNovelSlug, uniqueChapterSlug, recomputeNovelStats } from "@/modules/novels/authoring";
import { enqueueNovelSync } from "@/server/queues/search-sync";

const bodySchema = z.object({
  gutendexId: z.number().int().positive(),
  maxChapters: z.number().int().min(1).max(200).default(60),
});

type GutendexBook = {
  id: number;
  title: string;
  authors: Array<{ name: string }>;
  summaries?: string[];
  subjects?: string[];
  bookshelves?: string[];
  languages?: string[];
  formats?: Record<string, string>;
  download_count?: number;
};

function stripGutenbergBoilerplate(text: string): string {
  // Remove common Gutenberg header/footer markers when present.
  const start = text.search(/\*\*\*\s*START OF (THIS|THE) PROJECT GUTENBERG EBOOK/i);
  const end = text.search(/\*\*\*\s*END OF (THIS|THE) PROJECT GUTENBERG EBOOK/i);
  let body = text;
  if (start >= 0) body = body.slice(body.indexOf("\n", start) + 1);
  if (end > 0) body = body.slice(0, end);
  return body.replace(/\r\n/g, "\n").trim();
}

function splitIntoChapters(text: string, maxChapters: number): Array<{ title: string; content: string }> {
  // Split on common chapter headings; fall back to size-based chunks.
  const lines = text.split("\n");
  const indices: Array<{ index: number; title: string }> = [];
  const headingRe = /^(chapter\s+[ivxlcdm0-9]+([^\n]{0,80})|book\s+[ivxlcdm0-9]+([^\n]{0,80})|part\s+[ivxlcdm0-9]+([^\n]{0,80}))/i;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (line.length > 0 && line.length < 120 && headingRe.test(line)) {
      indices.push({ index: i, title: line.replace(/\s+/g, " ").trim() });
    }
  }

  const chunks: Array<{ title: string; content: string }> = [];
  if (indices.length >= 2) {
    for (let i = 0; i < indices.length && chunks.length < maxChapters; i++) {
      const start = indices[i].index;
      const end = i + 1 < indices.length ? indices[i + 1].index : lines.length;
      const content = lines.slice(start, end).join("\n").trim();
      if (content.length < 200) continue; // skip TOC/noise
      chunks.push({ title: indices[i].title.slice(0, 180), content });
    }
  }

  if (chunks.length === 0) {
    // Size-based fallback (~12k chars per chunk).
    const size = 12000;
    let n = 1;
    for (let i = 0; i < text.length && chunks.length < maxChapters; i += size) {
      const slice = text.slice(i, i + size).trim();
      if (slice.length < 200) continue;
      chunks.push({ title: `Part ${n++}`, content: slice });
    }
  }

  return chunks.slice(0, maxChapters);
}

function toHtml(text: string): string {
  // Minimal plain-text -> paragraph HTML (Tiptap stores HTML).
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const paras = text
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${esc(p).replace(/\n/g, "<br />")}</p>`);
  return paras.join("\n") || `<p>${esc(text)}</p>`;
}

function wordCount(text: string): number {
  const m = text.trim().match(/\S+/g);
  return m ? m.length : 0;
}

async function fetchBook(gutendexId: number): Promise<GutendexBook> {
  const res = await fetch(`https://gutendex.com/books/${gutendexId}`, {
    headers: { "accept": "application/json", "user-agent": "NovelVerse/1.0 (public-domain import)" },
    signal: AbortSignal.timeout(15000),
  });
  if (res.status === 404) throw ApiError.notFound("Gutendex book not found.");
  if (!res.ok) throw new ApiError(502, "UPSTREAM_ERROR", `Gutendex request failed (${res.status}).`);
  return (await res.json()) as GutendexBook;
}

function pickTextUrl(formats: Record<string, string> | undefined): string | null {
  if (!formats) return null;
  // Prefer plain text; fall back to utf-8 text variants.
  const entries = Object.entries(formats);
  const preferred = entries.find(([k]) => /^text\/plain/.test(k) && !k.includes("zip"));
  if (preferred) return preferred[1];
  const anyText = entries.find(([k, v]) => k.startsWith("text/plain") && !v.endsWith(".zip"));
  return anyText?.[1] ?? null;
}

/**
 * POST /api/admin/import/gutendex
 * Import a PUBLIC-DOMAIN book from Gutendex (Project Gutenberg catalog).
 * Creates a novel + chapters owned by the admin's author profile.
 * This is legal for public-domain texts; it does NOT scrape copyrighted sites.
 */
export async function POST(request: Request) {
  try {
    await enforceRateLimit(request, "api:admin:import", { limit: 5, windowMs: 60_000 });
    const user = await requirePermission("novel:manage-any");
    const { gutendexId, maxChapters } = await parseBody(request, bodySchema);

    const source = await prisma.source.upsert({
      where: { key: "gutendex" },
      update: {},
      create: {
        key: "gutendex",
        name: "Gutendex (Project Gutenberg)",
        baseUrl: "https://gutendex.com",
        adapter: "gutendex",
        status: "ACTIVE",
        enabled: true,
        attribution: "Project Gutenberg via Gutendex",
        rateLimitPerMinute: 30,
      },
    });

    const existing = await prisma.sourceRecord.findUnique({
      where: { sourceId_externalId_kind: { sourceId: source.id, externalId: String(gutendexId), kind: "novel" } },
    });
    if (existing) throw ApiError.conflict("This Gutendex book has already been imported.");

    const book = await fetchBook(gutendexId);
    const textUrl = pickTextUrl(book.formats);
    if (!textUrl) throw ApiError.badRequest("No plain-text format available for this book.");

    const textRes = await fetch(textUrl, {
      headers: { "user-agent": "NovelVerse/1.0 (public-domain import)" },
      signal: AbortSignal.timeout(30000),
    });
    if (!textRes.ok) throw new ApiError(502, "UPSTREAM_ERROR", `Could not download book text (${textRes.status}).`);
    const raw = stripGutenbergBoilerplate(await textRes.text());
    if (raw.length < 500) throw ApiError.badRequest("Downloaded text is too small to import.");

    const chapters = splitIntoChapters(raw, maxChapters);
    if (chapters.length === 0) throw ApiError.badRequest("Could not split book into chapters.");

    const author = await ensureAuthorProfile(user.id, user.name);
    const title = book.title.slice(0, 200);
    const slug = await uniqueNovelSlug(title);
    const synopsis = (book.summaries?.[0] ?? `Public-domain work by ${(book.authors ?? []).map((a) => a.name).join(", ") || "Unknown author"}, imported from Project Gutenberg (Gutendex #${book.id}).`).slice(0, 2000);
    const language = (book.languages?.[0] ?? "en").slice(0, 12);

    const novel = await prisma.$transaction(async (tx) => {
      const created = await tx.novel.create({
        data: {
          title,
          slug,
          synopsis,
          description: `Source: Project Gutenberg (Gutendex #${book.id}). Public domain. Authors: ${(book.authors ?? []).map((a) => a.name).join(", ") || "Unknown"}.`,
          language,
          origin: "AUTHORIZED_IMPORT",
          status: "ONGOING",
          visibility: "PUBLIC",
          publishedAt: new Date(),
          ownerId: author.id,
        },
      });

      for (let i = 0; i < chapters.length; i++) {
        const ch = chapters[i];
        const content = toHtml(ch.content);
        await tx.chapter.create({
          data: {
            novelId: created.id,
            number: i + 1,
            title: ch.title.slice(0, 200),
            slug: await uniqueChapterSlug(`${title}-${ch.title}-${i + 1}`),
            content,
            wordCount: wordCount(ch.content),
            status: "PUBLISHED",
            publishedAt: new Date(),
          },
        });
      }

      await tx.sourceRecord.create({
        data: {
          sourceId: source.id,
          externalId: String(book.id),
          kind: "novel",
          payload: { title: book.title, authors: book.authors, gutendexId: book.id, subjects: (book.subjects ?? []).slice(0, 20) },
        },
      });

      await tx.importRecord.create({
        data: {
          sourceId: source.id,
          novelId: created.id,
          userId: user.id,
          type: "CONTENT",
          status: "COMPLETED",
          // Project Gutenberg texts are public domain.
          rightsConfirmed: true,
          stats: { chaptersImported: chapters.length, gutendexId: book.id },
        },
      });

      return created;
    });

    await recomputeNovelStats(novel.id);
    void enqueueNovelSync(novel.id).catch(() => undefined);

    return ok({ novel: { id: novel.id, slug: novel.slug, title: novel.title }, chaptersImported: chapters.length, source: "gutendex", gutendexId: book.id });
  } catch (err) {
    return handleApiError(err);
  }
}
