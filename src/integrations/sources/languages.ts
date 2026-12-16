/**
 * Language-name → code mapping shared by source adapters.
 *
 * Sources expose human language names ("English", "中文", ...), while
 * `Novel.language` stores short codes. Unknown names are slugged to a short
 * lowercase token instead of being dropped.
 */

const LANGUAGE_CODES: Record<string, string> = {
  english: "en",
  chinese: "zh",
  "中文": "zh",
  spanish: "es",
  "español": "es",
  french: "fr",
  "français": "fr",
  german: "de",
  deutsch: "de",
  japanese: "ja",
  "日本語": "ja",
  korean: "ko",
  "한국어": "ko",
  russian: "ru",
  portuguese: "pt",
  italian: "it",
  polski: "pl",
  polish: "pl",
  dutch: "nl",
  indonesian: "id",
  thai: "th",
  vietnamese: "vi",
};

/** Language name → ISO-ish code (unknown names pass through, slugged). */
export function languageCode(name: string | null | undefined): string | null {
  if (!name) return null;
  const key = name.trim().toLowerCase();
  const known = LANGUAGE_CODES[key];
  if (known) return known;
  const slug = key.replace(/[^a-z]/g, "").slice(0, 12);
  return slug.length > 0 ? slug : null;
}
