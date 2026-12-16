/**
 * Rights gate for external source imports.
 *
 * NovelVerse only aggregates sources that granted a capability
 * (`SourcePermission`) and only stores third-party chapter text when the
 * source has the FULL_TEXT capability *and* an administrator explicitly
 * confirmed the rights to redistribute it. Everything else stays a
 * metadata-only external reference. This module is pure (no I/O) so the
 * policy is unit-tested independently of the database.
 */

export const SOURCE_CAPABILITIES = ["METADATA", "SEARCH", "CHAPTER_LISTING", "FULL_TEXT"] as const;
export type SourceCapabilityKey = (typeof SOURCE_CAPABILITIES)[number];

export function isSourceCapability(value: string): value is SourceCapabilityKey {
  return (SOURCE_CAPABILITIES as readonly string[]).includes(value);
}

/** What the caller wants to import. */
export type ImportRequest = "metadata" | "chapter_list" | "content";

const REQUIRED_CAPABILITY: Record<ImportRequest, SourceCapabilityKey> = {
  metadata: "METADATA",
  chapter_list: "CHAPTER_LISTING",
  content: "FULL_TEXT",
};

export type ImportDecision =
  | { allowed: true; mode: ImportRequest; storesChapterText: boolean }
  | { allowed: false; code: "SOURCE_CAPABILITY_DENIED" | "RIGHTS_NOT_CONFIRMED"; message: string };

/** Decide whether an import may proceed, and whether chapter text may be stored. */
export function decideImport(input: {
  requested: ImportRequest;
  granted: readonly SourceCapabilityKey[];
  rightsConfirmed?: boolean;
}): ImportDecision {
  const { requested, granted } = input;

  if (requested === "content" && !input.rightsConfirmed) {
    return {
      allowed: false,
      code: "RIGHTS_NOT_CONFIRMED",
      message:
        "Importing chapter text requires confirming that you hold the rights to redistribute it.",
    };
  }

  const required = REQUIRED_CAPABILITY[requested];
  if (!granted.includes(required)) {
    return {
      allowed: false,
      code: "SOURCE_CAPABILITY_DENIED",
      message: `This source has not granted the ${required} capability.`,
    };
  }

  return { allowed: true, mode: requested, storesChapterText: requested === "content" };
}

/** Granted capability keys from `SourcePermission` rows (unknown keys dropped). */
export function grantedCapabilities(
  rows: ReadonlyArray<{ capability: string; granted: boolean }>,
): SourceCapabilityKey[] {
  const result: SourceCapabilityKey[] = [];
  for (const row of rows) {
    if (row.granted && isSourceCapability(row.capability) && !result.includes(row.capability)) {
      result.push(row.capability);
    }
  }
  return result;
}
