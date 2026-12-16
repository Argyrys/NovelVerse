import type { ZodType } from "zod";

/** Helpers for reading Next.js search params safely. */

export function firstParam(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

/**
 * Parse route `searchParams` with a Zod schema. Returns `null` when the input
 * does not validate, so pages can fall back to defaults instead of crashing.
 */
export function parseSearchParams<T>(
  schema: ZodType<T>,
  params: Record<string, string | string[] | undefined>,
): T | null {
  const flat: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(params)) {
    flat[key] = firstParam(value);
  }
  const result = schema.safeParse(flat);
  return result.success ? result.data : null;
}

/** Build an href preserving existing query params while overriding one key. */
export function withParams(
  base: string,
  overrides: Record<string, string | number | null | undefined>,
  current: Record<string, string | string[] | undefined> = {},
): string {
  const url = new URLSearchParams();
  for (const [key, value] of Object.entries(current)) {
    const flat = firstParam(value);
    if (flat !== undefined) url.set(key, flat);
  }
  for (const [key, value] of Object.entries(overrides)) {
    if (value === null || value === undefined || value === "") url.delete(key);
    else url.set(key, String(value));
  }
  const qs = url.toString();
  return qs ? `${base}?${qs}` : base;
}
