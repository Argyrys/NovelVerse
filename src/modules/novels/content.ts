/**
 * Content helpers for chapter bodies stored as rich-text HTML.
 *
 * Convention: everything written through the API is normalized to sanitized
 * HTML (Tiptap's format). Older plain-text rows (seed data) still exist, so
 * readers must handle both — `isRichText` decides which render path to use.
 */

import sanitizeHtml from "sanitize-html";

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

/** Allowlist matching Tiptap StarterKit output (what our editors produce). */
const RICH_TEXT_OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: [
    "p",
    "br",
    "strong",
    "em",
    "s",
    "u",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "ul",
    "ol",
    "li",
    "blockquote",
    "pre",
    "code",
    "hr",
  ],
  allowedAttributes: {},
  disallowedTagsMode: "discard",
};

/** True when content looks like markup rather than plain text. */
export function isRichText(content: string): boolean {
  return /<[a-z][\s\S]*>/i.test(content);
}

/** Strip anything outside the editor's tag allowlist (XSS defense in depth). */
export function sanitizeRichText(html: string): string {
  return sanitizeHtml(html, RICH_TEXT_OPTIONS);
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Normalize incoming chapter/translation content to sanitized HTML:
 *  - markup is passed through the allowlist sanitizer,
 *  - plain text is wrapped into paragraphs (blank lines separate them),
 *  - empty content stays empty.
 */
export function normalizeRichText(content: string): string {
  const trimmed = content.trim();
  if (!trimmed) return "";
  if (isRichText(trimmed)) return sanitizeRichText(trimmed);
  return trimmed
    .split(/\n{2,}/)
    .filter(Boolean)
    .map((paragraph) => `<p>${escapeHtml(paragraph).replace(/\n/g, "<br />")}</p>`)
    .join("");
}

/** Count whitespace-separated words in an HTML string. */
export function countWordsFromHtml(html: string): number {
  const text = html
    .replace(/<[^>]*>/g, " ")
    .replace(/&[a-z]+;/gi, (match) => ENTITIES[match.slice(1, -1).toLowerCase()] ?? match);
  const parts = text.trim().split(/\s+/).filter(Boolean);
  return parts.length;
}
