/**
 * Language code helpers shared by server routes and client components.
 * Codes are stored lowercase (e.g. "en", "zh-cn"); labels are display only.
 */

const LANGUAGE_LABELS: Record<string, string> = {
  en: "English",
  es: "Spanish",
  fr: "French",
  de: "German",
  pt: "Portuguese",
  it: "Italian",
  ru: "Russian",
  ja: "Japanese",
  ko: "Korean",
  zh: "Chinese",
  "zh-cn": "Chinese (Simplified)",
  "zh-tw": "Chinese (Traditional)",
  ar: "Arabic",
  hi: "Hindi",
  id: "Indonesian",
  vi: "Vietnamese",
  th: "Thai",
  tr: "Turkish",
  nl: "Dutch",
  pl: "Polish",
  uk: "Ukrainian",
  sv: "Swedish",
};

/** Human-readable name for a language code (falls back to the code). */
export function languageLabel(code: string): string {
  const key = code.toLowerCase();
  return LANGUAGE_LABELS[key] ?? key.toUpperCase();
}

/** Common languages offered as suggestions in the translation forms. */
export const COMMON_LANGUAGES = Object.keys(LANGUAGE_LABELS);
