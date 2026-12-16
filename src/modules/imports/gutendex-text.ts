/**
 * Pure text helpers for the Gutendex (Project Gutenberg) importer.
 *
 * Kept free of database/network imports so they can be unit-tested directly.
 */

import { slugify } from "@/lib/slug";
import { normalizeTag } from "@/modules/sources/mapping";

/** Remove the Project Gutenberg header/footer when present. */
export function stripGutenbergBoilerplate(text: string): string {
  let body = text;

  const start = /\*\*\*\s*START OF (?:THIS|THE) PROJECT GUTENBERG EBOOK[^\n]*/i.exec(body);
  if (start) body = body.slice(start.index + start[0].length);

  // Search the already-trimmed body so offsets stay correct.
  const end = /\*\*\*\s*END OF (?:THIS|THE) PROJECT GUTENBERG EBOOK[^\n]*/i.exec(body);
  if (end) body = body.slice(0, end.index);

  return body.replace(/\r\n/g, "\n").trim();
}

/** Split book text on chapter headings, falling back to size-based chunks. */
export function splitIntoChapters(
  text: string,
  maxChapters: number,
): Array<{ title: string; content: string }> {
  const lines = text.split("\n");
  const indices: Array<{ index: number; title: string }> = [];
  const headingRe =
    /^(chapter\s+[ivxlcdm0-9]+([^\n]{0,80})|book\s+[ivxlcdm0-9]+([^\n]{0,80})|part\s+[ivxlcdm0-9]+([^\n]{0,80}))/i;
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

/** Minimal plain-text → paragraph HTML (the editor stores Tiptap HTML). */
export function plainTextToHtml(text: string): string {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const paras = text
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${esc(p).replace(/\n/g, "<br />")}</p>`);
  return paras.join("\n") || `<p>${esc(text)}</p>`;
}

export function countWords(text: string): number {
  const match = text.trim().match(/\S+/g);
  return match ? match.length : 0;
}

/** Best plain-text download URL from a Gutendex `formats` map. */
export function pickTextUrl(formats: Record<string, string> | undefined): string | null {
  if (!formats) return null;
  // Some archives expose zipped text under a `text/plain` key, so the value
  // (not just the key) decides whether it's usable.
  const entry = Object.entries(formats).find(
    ([key, value]) => /^text\/plain/i.test(key) && !/\.zip(?:$|\?)/i.test(value),
  );
  return entry?.[1] ?? null;
}

/**
 * Match raw subject/shelf names against the catalog's genre slugs.
 * Whole-token matching ("Fantasy fiction" → fantasy) without false hits
 * like "tragicomedy" → comedy. Unmatched names become tags.
 */
export function matchGenres(
  raw: readonly string[],
  knownGenres: ReadonlyArray<{ id: string; slug: string }>,
): { genreIds: string[]; tags: string[] } {
  const genreIds = new Set<string>();
  const tags: string[] = [];
  const seen = new Set<string>();

  for (const item of raw) {
    const name = normalizeTag(item);
    if (!name) continue;
    const slug = slugify(name);
    if (seen.has(slug)) continue;
    seen.add(slug);

    const tokens = slug.split("-");
    const matched = knownGenres.filter((genre) => {
      const needle = genre.slug.split("-");
      for (let i = 0; i + needle.length <= tokens.length; i++) {
        if (needle.every((word, offset) => tokens[i + offset] === word)) return true;
      }
      return false;
    });

    if (matched.length > 0) {
      for (const genre of matched) genreIds.add(genre.id);
    } else {
      tags.push(name);
    }
  }

  return { genreIds: [...genreIds], tags };
}
