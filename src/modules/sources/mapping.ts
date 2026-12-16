/**
 * Pure mapping helpers between source metadata and NovelVerse records.
 *
 * Fanfic sources (MTL sites especially) expose a loose tag soup: fandom
 * names, pairings, warnings, "Chinese Novel", "Mature", status words. We map
 * what the catalog understands (genres) onto existing taxonomy rows, turn
 * the rest into tags, and derive safe defaults for the Novel columns.
 */

import type { NovelStatus } from "@prisma/client";
import { slugify } from "@/lib/slug";

const LANGUAGE_HINTS: Array<{ pattern: RegExp; code: string }> = [
  { pattern: /\b(?:chinese|mandarin|cn|zh)\b/i, code: "zh" },
  { pattern: /\b(?:korean|kr|ko)\b/i, code: "ko" },
  { pattern: /\b(?:japanese|jp|ja)\b/i, code: "ja" },
  { pattern: /\b(?:spanish|es)\b/i, code: "es" },
  { pattern: /\b(?:russian|ru)\b/i, code: "ru" },
  { pattern: /\b(?:french|fr)\b/i, code: "fr" },
  { pattern: /\b(?:german|de)\b/i, code: "de" },
  { pattern: /\b(?:indonesian|id)\b/i, code: "id" },
  { pattern: /\b(?:thai|th)\b/i, code: "th" },
];

/** Raw source status text → catalog status. Unknown means ONGOING. */
export function mapSourceStatus(raw: string | null | undefined): NovelStatus {
  const text = (raw ?? "").toLowerCase();
  if (/\b(?:complete|completed|finished|ended)\b/.test(text)) return "COMPLETED";
  if (/\b(?:hiatus|paused|on hold)\b/.test(text)) return "HIATUS";
  if (/\b(?:dropped|abandoned|discontinued)\b/.test(text)) return "DROPPED";
  return "ONGOING";
}

/** True when any hint looks like an adult-content label. */
export function detectAdult(hints: readonly string[]): boolean {
  return hints.some((hint) => /\b(?:adult|mature|smut|nsfw|explicit|18\+)\b/i.test(hint));
}

/** Best-effort original language from tags/genres like "Chinese Novel". */
export function detectOriginalLanguage(hints: readonly string[]): string | null {
  for (const hint of hints) {
    for (const { pattern, code } of LANGUAGE_HINTS) {
      if (pattern.test(hint)) return code;
    }
  }
  return null;
}

/** Trim/normalize a raw tag; returns null for empty labels. */
export function normalizeTag(raw: string): string | null {
  const name = raw
    .replace(/^#/, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
  return name.length > 0 ? name : null;
}

/**
 * Deduplicate by slug while preserving display names, then split into
 * genres (already in the catalog) and tags (everything else).
 */
export function partitionTaxonomy(
  raw: readonly string[],
  knownGenreSlugs: ReadonlySet<string>,
): { genres: string[]; tags: string[] } {
  const genres: string[] = [];
  const tags: string[] = [];
  const seen = new Set<string>();

  for (const item of raw) {
    const name = normalizeTag(item);
    if (!name) continue;
    const slug = slugify(name);
    if (seen.has(slug)) continue;
    seen.add(slug);
    if (knownGenreSlugs.has(slug)) genres.push(name);
    else tags.push(name);
  }

  return { genres, tags };
}

/** Deduplicate names by slug (keeps the first display name). */
export function uniqueBySlug(names: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const name of names) {
    const normalized = normalizeTag(name);
    if (!normalized) continue;
    const slug = slugify(normalized);
    if (seen.has(slug)) continue;
    seen.add(slug);
    result.push(normalized);
  }
  return result;
}

/** Synopsis fallback when the source page has no summary. */
export function buildSynopsis(input: {
  synopsis: string;
  sourceName: string;
  author: string | null;
}): string {
  const text = input.synopsis.replace(/\s+/g, " ").trim();
  if (text) return text.slice(0, 2000);
  return `A fanfic hosted on ${input.sourceName}${input.author ? ` by ${input.author}` : ""}.`.slice(0, 2000);
}

/** Honest provenance blurb stored in `Novel.description`. */
export function buildNovelDescription(input: {
  sourceName: string;
  sourceUrl: string;
  author: string | null;
  attribution: string;
  storedChapterText: boolean;
}): string {
  const parts = [
    `Fanfic reference imported from ${input.sourceName}.`,
    input.author ? `Original author: ${input.author}.` : null,
    `Source: ${input.sourceUrl}.`,
    input.storedChapterText
      ? "Chapter text was imported after an administrator confirmed the rights to redistribute it; keep the source attribution visible when displaying it."
      : "Chapter text remains on the source site; this catalog entry stores metadata only.",
    input.attribution ? `Attribution: ${input.attribution}.` : null,
  ];
  return parts.filter(Boolean).join(" ").slice(0, 5000);
}

/** Truncate to a maximum length without leaving dangling whitespace. */
export function clampText(text: string, max: number): string {
  const trimmed = text.trim();
  return trimmed.length <= max ? trimmed : `${trimmed.slice(0, max - 1).trimEnd()}…`;
}
