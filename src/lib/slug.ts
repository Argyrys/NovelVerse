/**
 * URL-safe slug helpers. Slugs are unique per collection; callers resolve
 * collisions by appending a short suffix (see `withUniqueSuffix`).
 */

export function slugify(input: string): string {
  const base = input
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/['’`]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);

  return base.length > 0 ? base : "untitled";
}

/** Append a short deterministic suffix, e.g. "the-ashen-crown-x7k2". */
export function withUniqueSuffix(slug: string, suffix: string): string {
  return `${slug}-${suffix}`;
}

/** Short random suffix usable inside slugs (lowercase base36). */
export function randomSlugSuffix(length = 6): string {
  return Math.random().toString(36).slice(2, 2 + length);
}
