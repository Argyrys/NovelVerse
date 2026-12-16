/**
 * Pure reading-progress helpers shared by the reader UI and the API.
 * Kept dependency-free so they can be unit-tested without a database.
 */

/** Cross-device resume payload for a single chapter. */
export type ResumeState = {
  /** Saved scroll offset in pixels. */
  position: number;
  /** Saved scroll percentage of the chapter (0–100). */
  percentage: number;
  /** Whether the chapter was already finished. */
  completed: boolean;
};

/** Clamp a scroll percentage into 0–100, rounded to one decimal. */
export function clampPercentage(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, Math.round(value * 10) / 10));
}

/**
 * Whether a saved progress row should be restored as a scroll position.
 *
 * - Completed chapters restart from the top (the reader finished them).
 * - Rows under 1% or with no scroll offset have nothing worth restoring.
 */
export function shouldRestorePosition(
  resume: ResumeState | null | undefined,
): resume is ResumeState {
  if (!resume) return false;
  if (resume.completed) return false;
  if (resume.percentage < 1) return false;
  return resume.position > 0;
}

/** Whole minutes left in a chapter at the given scroll percentage (220 wpm). */
export function readingTimeLeftMinutes(wordCount: number, percentage: number): number {
  if (!Number.isFinite(wordCount) || wordCount <= 0) return 0;
  const remaining = wordCount * (1 - clampPercentage(percentage) / 100);
  return Math.max(0, Math.ceil(remaining / 220));
}

/** Scroll offset → clamped percentage of the scrollable range. */
export function scrollPercentage(scrollY: number, maxScroll: number): number {
  if (!Number.isFinite(scrollY) || maxScroll <= 0) return 0;
  return clampPercentage((scrollY / maxScroll) * 100);
}

/**
 * Scroll offset to restore for a resume state.
 * Percentage wins because it is device-independent (viewport heights differ
 * across devices); the pixel offset is only a fallback.
 */
export function restoreScrollTarget(resume: ResumeState, maxScroll: number): number {
  if (maxScroll <= 0) return 0;
  if (resume.percentage >= 1) {
    return Math.min(maxScroll, Math.round((resume.percentage / 100) * maxScroll));
  }
  return Math.min(resume.position, maxScroll);
}

/* ----------------------- guest (localStorage) resume ---------------------- */

/** chapterId → resume state map persisted for signed-out readers. */
export type ResumeMap = Record<string, ResumeState>;

/**
 * Insert/replace a chapter's resume state, keeping insertion order and
 * capping the map so localStorage cannot grow without bound.
 */
export function upsertLocalResume(
  map: ResumeMap,
  chapterId: string,
  state: ResumeState,
  cap = 50,
): ResumeMap {
  const next: ResumeMap = { ...map };
  delete next[chapterId]; // re-insert to move this chapter to the end
  next[chapterId] = { ...state };
  const keys = Object.keys(next);
  for (const key of keys.slice(0, Math.max(0, keys.length - cap))) delete next[key];
  return next;
}

/** Read a chapter's locally saved resume state (browser only). */
export function loadLocalResume(chapterId: string): ResumeState | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem("novelverse:reader-resume:v1");
    if (!raw) return null;
    const entry = (JSON.parse(raw) as ResumeMap)[chapterId];
    if (!entry || typeof entry.position !== "number" || typeof entry.percentage !== "number") {
      return null;
    }
    return { position: entry.position, percentage: entry.percentage, completed: !!entry.completed };
  } catch {
    return null;
  }
}

/** Persist a chapter's resume state for signed-out readers (browser only). */
export function saveLocalResume(chapterId: string, state: ResumeState): void {
  if (typeof window === "undefined") return;
  try {
    const raw = window.localStorage.getItem("novelverse:reader-resume:v1");
    const map = raw ? (JSON.parse(raw) as ResumeMap) : {};
    window.localStorage.setItem(
      "novelverse:reader-resume:v1",
      JSON.stringify(upsertLocalResume(map, chapterId, state)),
    );
  } catch {
    /* storage may be unavailable — resume simply won't persist */
  }
}
