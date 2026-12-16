"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  List,
  Maximize2,
  Minimize2,
  Minus,
  Moon,
  Pause,
  Play,
  Plus,
  Settings2,
  Sun,
  Type as TypeIcon,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/cn";
import { Button } from "@/components/ui/button";
import type { ChapterDetailDTO } from "@/modules/novels/types";
import { isRichText, sanitizeRichText } from "@/modules/novels/content";
import { languageLabel } from "@/modules/translations/languages";
import {
  loadLocalResume,
  readingTimeLeftMinutes,
  restoreScrollTarget,
  saveLocalResume,
  scrollPercentage,
  shouldRestorePosition,
  type ResumeState,
} from "@/modules/progress/helpers";

export type ReaderPrefs = {
  fontSize: number;
  fontFamily: "serif" | "sans" | "mono";
  lineHeight: number;
  readingWidth: number;
  theme: "dark" | "light" | "sepia";
};

const STORAGE_KEY = "novelverse:reader-prefs:v1";

const DEFAULT_PREFS: ReaderPrefs = {
  fontSize: 18,
  fontFamily: "serif",
  lineHeight: 1.75,
  readingWidth: 680,
  theme: "dark",
};

const FONT_STACKS: Record<ReaderPrefs["fontFamily"], string> = {
  serif: 'Georgia, "Iowan Old Style", "Times New Roman", serif',
  sans: 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif',
  mono: 'ui-monospace, "SF Mono", "Cascadia Code", Menlo, monospace',
};

const THEME_VARS: Record<ReaderPrefs["theme"], Record<string, string>> = {
  dark: {},
  light: {
    "--background": "#faf9f7",
    "--foreground": "#1b1b1f",
    "--muted-foreground": "#5b5b66",
    "--surface": "#ffffff",
    "--surface-elevated": "#f1f0ee",
    "--border": "#e3e1dc",
    "--primary": "#6d4fd6",
  },
  sepia: {
    "--background": "#f4ecd8",
    "--foreground": "#3b2f1e",
    "--muted-foreground": "#6b5b3e",
    "--surface": "#efe5ce",
    "--surface-elevated": "#e9dcc2",
    "--border": "#d9c8a4",
    "--primary": "#8a6d3b",
  },
};

function loadLocalPrefs(): ReaderPrefs {
  if (typeof window === "undefined") return DEFAULT_PREFS;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PREFS;
    return { ...DEFAULT_PREFS, ...(JSON.parse(raw) as Partial<ReaderPrefs>) };
  } catch {
    return DEFAULT_PREFS;
  }
}

type Props = {
  chapter: ChapterDetailDTO;
  isLoggedIn: boolean;
  serverPrefs?: Partial<ReaderPrefs> | null;
  /** Saved position in this chapter (signed-in users; guests load their own). */
  resume?: ResumeState | null;
  /**
   * Rendered inside the themed reading container (after the article), so
   * sections like chapter comments inherit the reader's live theme vars.
   */
  footer?: React.ReactNode;
};

/** Distraction-free reading surface with full typography controls. */
export function Reader({ chapter, isLoggedIn, serverPrefs, resume, footer }: Props) {
  const router = useRouter();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);

  const [prefs, setPrefs] = useState<ReaderPrefs>(DEFAULT_PREFS);
  const [hydrated, setHydrated] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showToc, setShowToc] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [autoScroll, setAutoScroll] = useState(false);
  const [scrollSpeed, setScrollSpeed] = useState(40);
  const [progress, setProgress] = useState(0);
  const [tocItems, setTocItems] = useState<
    Array<{ id: string; number: number; title: string }> | null
  >(null);
  const [tocLoading, setTocLoading] = useState(false);
  const [syncState, setSyncState] = useState<"idle" | "saving" | "saved" | "error">("idle");

  // Chapters are stored as sanitized HTML (Tiptap); legacy rows are plain text.
  const richHtml = useMemo(
    () => (isRichText(chapter.content) ? sanitizeRichText(chapter.content) : null),
    [chapter.content],
  );
  const paragraphs = useMemo(() => {
    const blocks = chapter.content
      .split(/\n{2,}/)
      .map((block) => block.trim())
      .filter(Boolean);
    return blocks.length > 0 ? blocks : [chapter.content];
  }, [chapter.content]);

  const requestedLanguage = chapter.requestedLanguage ?? null;
  const availableLanguages = chapter.availableLanguages ?? [];
  const langQuery = requestedLanguage ? `?lang=${requestedLanguage}` : "";

  /* ---------------- preferences: local + server sync ---------------- */

  useEffect(() => {
    const local = loadLocalPrefs();
    let cancelled = false;

    async function hydrate() {
      let next = local;
      if (isLoggedIn && serverPrefs) {
        next = { ...local, ...serverPrefs };
      }
      if (!cancelled) {
        setPrefs(next);
        setHydrated(true);
      }
    }
    void hydrate();
    return () => {
      cancelled = true;
    };
  }, [isLoggedIn, serverPrefs]);

  const persistRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const updatePrefs = useCallback(
    (patch: Partial<ReaderPrefs>) => {
      setPrefs((current) => {
        const next = { ...current, ...patch };
        try {
          window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
        } catch {
          /* storage may be unavailable — preferences stay in memory */
        }
        if (isLoggedIn) {
          if (persistRef.current) clearTimeout(persistRef.current);
          persistRef.current = setTimeout(() => {
            void fetch("/api/me/settings", {
              method: "PATCH",
              headers: { "content-type": "application/json" },
              body: JSON.stringify(next),
            }).catch(() => undefined);
          }, 800);
        }
        return next;
      });
    },
    [isLoggedIn],
  );

  /* ---------------- scroll progress ---------------- */

  useEffect(() => {
    let frame = 0;
    function onScroll() {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const max = document.documentElement.scrollHeight - window.innerHeight;
        setProgress(max > 0 ? Math.min(100, (window.scrollY / max) * 100) : 0);
      });
    }
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [chapter.id]);

  /* ---------------- resume saved position on open ----------------------- */

  const resumedChapterRef = useRef<string | null>(null);
  const [resumeNotice, setResumeNotice] = useState<number | null>(null);

  useEffect(() => {
    if (!hydrated) return;
    if (resumedChapterRef.current === chapter.id) return;

    const saved = resume ?? (isLoggedIn ? null : loadLocalResume(chapter.id));
    if (!shouldRestorePosition(saved)) return;
    resumedChapterRef.current = chapter.id; // only latch once we actually restore

    // Wait a frame so the chapter's paragraphs are laid out before scrolling.
    const frame = requestAnimationFrame(() => {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const target = restoreScrollTarget(saved, max);
      if (target <= 0) return;
      window.scrollTo({ top: target, behavior: "auto" });
      setResumeNotice(Math.round(saved.percentage));
    });
    return () => cancelAnimationFrame(frame);
  }, [hydrated, chapter.id, resume, isLoggedIn]);

  /* ---------------- save reading progress (authenticated users) -------- */

  const savedRef = useRef(0);

  const persistProgress = useCallback(
    (final: boolean) => {
      const now = Date.now();
      if (!final && now - savedRef.current < 4000) return;
      savedRef.current = now;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const percentage = scrollPercentage(window.scrollY, max);
      const state: ResumeState = {
        position: Math.round(window.scrollY),
        percentage,
        completed: percentage > 95,
      };

      // Every reader keeps a local copy so progress survives logouts/devices.
      saveLocalResume(chapter.id, state);

      if (!isLoggedIn) return;
      setSyncState("saving");
      void fetch("/api/progress", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          novelId: chapter.novelId,
          chapterId: chapter.id,
          percentage: state.percentage,
          position: state.position,
          completed: state.completed,
        }),
        keepalive: true,
      })
        .then((response) => setSyncState(response.ok ? "saved" : "error"))
        .catch(() => setSyncState("error"));
    },
    [isLoggedIn, chapter.id, chapter.novelId],
  );

  useEffect(() => {
    const onBeforeUnload = () => persistProgress(true);
    const onVisibility = () => {
      if (document.visibilityState === "hidden") persistProgress(true);
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("visibilitychange", onVisibility);
    const interval = window.setInterval(() => persistProgress(false), 8000);

    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("visibilitychange", onVisibility);
      window.clearInterval(interval);
      persistProgress(true);
    };
  }, [persistProgress]);

  /* ---------------- auto-scroll ---------------- */

  useEffect(() => {
    if (!autoScroll) return;
    let raf = 0;
    let last = performance.now();
    function step(now: number) {
      const delta = now - last;
      last = now;
      window.scrollBy(0, (scrollSpeed / 1000) * delta);
      raf = requestAnimationFrame(step);
    }
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [autoScroll, scrollSpeed]);

  /* ---------------- table of contents ---------------- */

  const loadToc = useCallback(async () => {
    if (tocItems || tocLoading) return;
    setTocLoading(true);
    try {
      const response = await fetch(`/api/novels/${chapter.novelId}/chapters?pageSize=200`);
      const payload = await response.json();
      if (response.ok) {
        setTocItems(
          (payload.data?.items ?? []).map(
            (item: { id: string; number: number; title: string }) => ({
              id: item.id,
              number: item.number,
              title: item.title,
            }),
          ),
        );
      }
    } catch {
      toast.error("Could not load the chapter list.");
    } finally {
      setTocLoading(false);
    }
  }, [chapter.novelId, tocItems, tocLoading]);

  /* ---------------- fullscreen ---------------- */

  const toggleFullscreen = useCallback(() => {
    const node = containerRef.current;
    if (!node) return;
    if (!document.fullscreenElement) {
      void node.requestFullscreen().catch(() => toast.error("Fullscreen is not available."));
    } else {
      void document.exitFullscreen();
    }
  }, []);

  useEffect(() => {
    function onChange() {
      setFullscreen(!!document.fullscreenElement);
    }
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  /* ---------------- keyboard shortcuts ---------------- */

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;

      switch (event.key) {
        case "ArrowLeft":
          if (chapter.prev) router.push(`/read/${chapter.prev.id}${langQuery}`);
          break;
        case "ArrowRight":
          if (chapter.next) router.push(`/read/${chapter.next.id}${langQuery}`);
          break;
        case "f":
        case "F":
          toggleFullscreen();
          break;
        case "t":
        case "T": {
          const order: ReaderPrefs["theme"][] = ["dark", "sepia", "light"];
          const index = order.indexOf(prefs.theme);
          updatePrefs({ theme: order[(index + 1) % order.length] });
          break;
        }
        case "+":
        case "=":
          updatePrefs({ fontSize: Math.min(32, prefs.fontSize + 1) });
          break;
        case "-":
        case "_":
          updatePrefs({ fontSize: Math.max(12, prefs.fontSize - 1) });
          break;
        case "Escape":
          setShowSettings(false);
          setShowToc(false);
          setShowHelp(false);
          break;
        case "?":
          setShowHelp((value) => !value);
          break;
        case "p":
        case "P":
          setAutoScroll((value) => !value);
          break;
        default:
          break;
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [chapter.prev, chapter.next, langQuery, prefs, router, toggleFullscreen, updatePrefs]);

  /* ---------------- render ---------------- */

  const themeVars = THEME_VARS[prefs.theme] as React.CSSProperties;

  return (
    <div
      ref={containerRef}
      style={{ ...themeVars, colorScheme: prefs.theme === "dark" ? "dark" : "light" }}
      className={cn(
        "relative min-h-screen bg-[var(--background)] text-[var(--foreground)] transition-colors",
        fullscreen && "h-screen overflow-y-auto",
      )}
    >
      {/* Progress bar */}
      <div
        className="fixed inset-x-0 top-0 z-50 h-0.5 bg-transparent"
        role="progressbar"
        aria-valuenow={Math.round(progress)}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="Reading progress"
      >
        <div
          className="h-full bg-[var(--primary)] transition-[width] duration-150"
          style={{ width: `${progress}%` }}
        />
      </div>

      {/* Toolbar */}
      <header className="sticky top-0 z-40 border-b border-[var(--border)] bg-[color-mix(in_srgb,var(--background)_92%,transparent)] backdrop-blur">
        <div className="mx-auto flex h-14 max-w-5xl items-center gap-2 px-3 sm:px-4">
          <Link
            href={`/novels/${chapter.novel.slug}${langQuery}`}
            className="flex min-w-0 items-center gap-2 text-sm text-[var(--muted-foreground)] transition-colors hover:text-[var(--foreground)]"
          >
            <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden />
            <span className="hidden truncate sm:inline">{chapter.novel.title}</span>
            <span className="truncate sm:hidden">Back</span>
          </Link>

          <span className="mx-auto hidden truncate text-xs text-[var(--muted-foreground)] md:inline">
            Chapter {chapter.number} · {chapter.title}
          </span>

          <div className="ml-auto flex items-center gap-1.5">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-9 w-9"
              onClick={() => {
                setShowToc(true);
                void loadToc();
              }}
              aria-label="Chapter list"
              title="Chapter list (Esc to close)"
            >
              <List className="h-4 w-4" aria-hidden />
            </Button>

            <Button
              type="button"
              variant="ghost"
              size="icon"
              className={cn("h-9 w-9", autoScroll && "text-[var(--primary)]")}
              onClick={() => setAutoScroll((value) => !value)}
              aria-pressed={autoScroll}
              aria-label={autoScroll ? "Pause auto-scroll" : "Start auto-scroll"}
              title="Auto-scroll (P)"
            >
              {autoScroll ? <Pause className="h-4 w-4" aria-hidden /> : <Play className="h-4 w-4" aria-hidden />}
            </Button>

            {availableLanguages.length > 0 && (
              <select
                aria-label="Reading language"
                title="Reading language"
                value={requestedLanguage ?? ""}
                onChange={(event) => {
                  const value = event.target.value;
                  router.push(`/read/${chapter.id}${value ? `?lang=${value}` : ""}`);
                }}
                className="h-9 max-w-32 rounded-md border border-[var(--border)] bg-transparent px-2 text-xs text-[var(--muted-foreground)] transition-colors hover:text-foreground"
              >
                <option value="">Original</option>
                {availableLanguages.map((code) => (
                  <option key={code} value={code}>
                    {languageLabel(code)}
                  </option>
                ))}
              </select>
            )}

            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-9 w-9"
              onClick={() => setShowSettings((value) => !value)}
              aria-expanded={showSettings}
              aria-label="Reading settings"
              title="Reading settings"
            >
              <Settings2 className="h-4 w-4" aria-hidden />
            </Button>

            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-9 w-9"
              onClick={toggleFullscreen}
              aria-label={fullscreen ? "Exit fullscreen" : "Enter fullscreen"}
              title="Fullscreen (F)"
            >
              {fullscreen ? (
                <Minimize2 className="h-4 w-4" aria-hidden />
              ) : (
                <Maximize2 className="h-4 w-4" aria-hidden />
              )}
            </Button>
          </div>
        </div>

        {/* Settings panel */}
        {showSettings && (
          <div className="border-t border-[var(--border)] bg-[var(--surface)] px-4 py-4 animate-fade-in-up">
            <div className="mx-auto grid max-w-5xl gap-5 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
                  <TypeIcon className="h-3.5 w-3.5" aria-hidden /> Font size · {prefs.fontSize}px
                </p>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="h-8 w-8"
                    onClick={() => updatePrefs({ fontSize: Math.max(12, prefs.fontSize - 1) })}
                    aria-label="Decrease font size"
                  >
                    <Minus className="h-3.5 w-3.5" aria-hidden />
                  </Button>
                  <input
                    type="range"
                    min={12}
                    max={32}
                    value={prefs.fontSize}
                    onChange={(event) => updatePrefs({ fontSize: Number(event.target.value) })}
                    className="flex-1 accent-[var(--primary)]"
                    aria-label="Font size"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="h-8 w-8"
                    onClick={() => updatePrefs({ fontSize: Math.min(32, prefs.fontSize + 1) })}
                    aria-label="Increase font size"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden />
                  </Button>
                </div>
              </div>

              <div>
                <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
                  Typeface
                </p>
                <div className="flex gap-1.5">
                  {(["serif", "sans", "mono"] as const).map((family) => (
                    <button
                      key={family}
                      type="button"
                      onClick={() => updatePrefs({ fontFamily: family })}
                      aria-pressed={prefs.fontFamily === family}
                      className={cn(
                        "h-8 flex-1 rounded-md border px-2 text-xs capitalize transition-colors",
                        prefs.fontFamily === family
                          ? "border-[var(--primary)] text-[var(--primary)]"
                          : "border-[var(--border)] text-[var(--muted-foreground)] hover:text-[var(--foreground)]",
                      )}
                      style={{ fontFamily: FONT_STACKS[family] }}
                    >
                      {family}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
                  Line height · {prefs.lineHeight.toFixed(2)}
                </p>
                <input
                  type="range"
                  min={1.2}
                  max={2.4}
                  step={0.05}
                  value={prefs.lineHeight}
                  onChange={(event) => updatePrefs({ lineHeight: Number(event.target.value) })}
                  className="w-full accent-[var(--primary)]"
                  aria-label="Line height"
                />
                <p className="mb-2 mt-3 text-xs font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
                  Width · {prefs.readingWidth}px
                </p>
                <input
                  type="range"
                  min={420}
                  max={1100}
                  step={20}
                  value={prefs.readingWidth}
                  onChange={(event) => updatePrefs({ readingWidth: Number(event.target.value) })}
                  className="w-full accent-[var(--primary)]"
                  aria-label="Reading width"
                />
              </div>

              <div>
                <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
                  Theme
                </p>
                <div className="flex gap-1.5">
                  {([
                    { value: "dark", label: "Dark", icon: Moon },
                    { value: "sepia", label: "Sepia", icon: Sun },
                    { value: "light", label: "Light", icon: Sun },
                  ] as const).map(({ value, label, icon: Icon }) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => updatePrefs({ theme: value })}
                      aria-pressed={prefs.theme === value}
                      className={cn(
                        "inline-flex h-8 flex-1 items-center justify-center gap-1 rounded-md border px-2 text-xs transition-colors",
                        prefs.theme === value
                          ? "border-[var(--primary)] text-[var(--primary)]"
                          : "border-[var(--border)] text-[var(--muted-foreground)] hover:text-[var(--foreground)]",
                      )}
                    >
                      <Icon className="h-3.5 w-3.5" aria-hidden /> {label}
                    </button>
                  ))}
                </div>
                {autoScroll && (
                  <div className="mt-3">
                    <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
                      Scroll speed · {scrollSpeed}
                    </p>
                    <input
                      type="range"
                      min={10}
                      max={160}
                      step={5}
                      value={scrollSpeed}
                      onChange={(event) => setScrollSpeed(Number(event.target.value))}
                      className="w-full accent-[var(--primary)]"
                      aria-label="Auto-scroll speed"
                    />
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </header>

      {/* Content */}
      <main
        ref={contentRef}
        className="mx-auto px-4 py-10 sm:px-6"
        style={{ maxWidth: `${prefs.readingWidth}px` }}
      >
        <nav aria-label="Chapter navigation" className="mb-8 text-center">
          <Link
            href={`/novels/${chapter.novel.slug}${langQuery}`}
            className="text-xs uppercase tracking-[0.2em] text-[var(--muted-foreground)] transition-colors hover:text-[var(--primary)]"
          >
            {chapter.novel.title}
          </Link>
          <h1 className="mt-3 font-display text-2xl font-semibold leading-snug text-foreground sm:text-3xl">
            {chapter.title}
          </h1>
          <p className="mt-2 flex flex-wrap items-center justify-center gap-2 text-sm text-[var(--muted-foreground)]">
            <span>Chapter {chapter.number}</span>
            {chapter.translation ? (
              <span className="rounded-full border border-[var(--border)] px-2 py-0.5 text-[11px] uppercase tracking-wider text-[var(--primary)]">
                {languageLabel(chapter.translation.language)} translation
              </span>
            ) : null}
          </p>
          {requestedLanguage && !chapter.translation ? (
            <p className="mt-3 inline-block rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs text-[var(--muted-foreground)]">
              Not yet translated into {languageLabel(requestedLanguage)} — showing the original
              language.
            </p>
          ) : null}
        </nav>

        <article
          className={cn("text-foreground", !hydrated && "opacity-0")}
          style={{
            fontFamily: FONT_STACKS[prefs.fontFamily],
            fontSize: `${prefs.fontSize}px`,
            lineHeight: prefs.lineHeight,
          }}
        >
          {hydrated &&
            (richHtml !== null ? (
              <div className="nv-prose" dangerouslySetInnerHTML={{ __html: richHtml }} />
            ) : (
              paragraphs.map((paragraph, index) => (
                <p
                  key={index}
                  className={cn(
                    "mb-5",
                    index > 0 && prefs.fontFamily === "serif" && "indent-[1.5em]",
                  )}
                >
                  {paragraph}
                </p>
              ))
            ))}
        </article>

        {/* End-of-chapter navigation */}
        <nav className="mt-14 flex items-center justify-between gap-4 border-t border-[var(--border)] pt-6">
          {chapter.prev ? (
            <Link
              href={`/read/${chapter.prev.id}${langQuery}`}
              className="group flex max-w-[45%] flex-col items-start gap-1"
            >
              <span className="inline-flex items-center gap-1 text-xs uppercase tracking-wider text-[var(--muted-foreground)]">
                <ChevronLeft className="h-3.5 w-3.5" aria-hidden /> Previous
              </span>
              <span className="truncate text-sm text-foreground group-hover:text-[var(--primary)]">
                {chapter.prev.number}. {chapter.prev.title}
              </span>
            </Link>
          ) : (
            <span />
          )}
          {chapter.next ? (
            <Link
              href={`/read/${chapter.next.id}${langQuery}`}
              className="group flex max-w-[45%] flex-col items-end gap-1 text-right"
            >
              <span className="inline-flex items-center gap-1 text-xs uppercase tracking-wider text-[var(--muted-foreground)]">
                Next <ChevronRight className="h-3.5 w-3.5" aria-hidden />
              </span>
              <span className="truncate text-sm text-foreground group-hover:text-[var(--primary)]">
                {chapter.next.number}. {chapter.next.title}
              </span>
            </Link>
          ) : (
            <span />
          )}
        </nav>

        <p className="mt-8 text-center text-xs text-[var(--muted-foreground)]">
          {Math.round(progress)}% of this chapter
          {isLoggedIn ? (
            <span className="ml-1.5 inline-flex items-center gap-1">
              ·{" "}
              {syncState === "saving" ? (
                <span className="animate-pulse">syncing…</span>
              ) : syncState === "saved" ? (
                <span className="text-[var(--primary)]">✓ saved</span>
              ) : syncState === "error" ? (
                <span className="text-[var(--secondary)]">offline — will retry</span>
              ) : (
                <span>progress syncs automatically</span>
              )}
            </span>
          ) : null}
          <span className="ml-1.5">
            · {readingTimeLeftMinutes(chapter.wordCount, progress)} min left
          </span>
          <span className="ml-1.5">
            · press <kbd className="rounded border border-[var(--border)] px-1">?</kbd> for shortcuts
          </span>
        </p>
      </main>

      {/* Themed slot (chapter comments …) */}
      {footer}

      {/* Resume banner — offers a clean restart after a restored scroll */}
      {resumeNotice !== null && (
        <div
          role="status"
          className="fixed bottom-4 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 text-sm shadow-xl animate-fade-in-up"
        >
          <span className="text-[var(--muted-foreground)]">
            Resumed at <span className="text-foreground">{resumeNotice}%</span>
          </span>
          <button
            type="button"
            onClick={() => {
              window.scrollTo({ top: 0, behavior: "smooth" });
              setResumeNotice(null);
            }}
            className="text-xs font-medium text-[var(--primary)] hover:underline"
          >
            Start from top
          </button>
          <button
            type="button"
            onClick={() => setResumeNotice(null)}
            aria-label="Dismiss"
            className="text-[var(--muted-foreground)] hover:text-foreground"
          >
            <X className="h-3.5 w-3.5" aria-hidden />
          </button>
        </div>
      )}

      {/* Table of contents drawer */}
      {showToc && (
        <div className="fixed inset-0 z-50 flex" role="dialog" aria-modal="true" aria-label="Chapters">
          <div
            className="flex-1 bg-black/60"
            onClick={() => setShowToc(false)}
            aria-hidden
          />
          <div className="flex h-full w-full max-w-sm flex-col border-l border-[var(--border)] bg-[var(--surface)] shadow-2xl">
            <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-3">
              <h2 className="font-display text-sm font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
                Chapters
              </h2>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-8 w-8"
                onClick={() => setShowToc(false)}
                aria-label="Close chapter list"
              >
                <X className="h-4 w-4" aria-hidden />
              </Button>
            </div>
            <div className="flex-1 overflow-y-auto">
              {tocLoading ? (
                <p className="px-4 py-6 text-sm text-[var(--muted-foreground)]">Loading chapters…</p>
              ) : (
                <ol className="divide-y divide-[var(--border)]">
                  {tocItems?.map((item) => (
                    <li key={item.id}>
                      <Link
                        href={`/read/${item.id}${langQuery}`}
                        onClick={() => setShowToc(false)}
                        aria-current={item.id === chapter.id ? "page" : undefined}
                        className={cn(
                          "flex items-center gap-3 px-4 py-2.5 text-sm transition-colors hover:bg-[var(--surface-elevated)]",
                          item.id === chapter.id
                            ? "bg-[color-mix(in_srgb,var(--primary)_12%,transparent)] text-[var(--primary)]"
                            : "text-[var(--muted-foreground)]",
                        )}
                      >
                        <span className="w-6 shrink-0 text-right font-mono text-xs">{item.number}</span>
                        <span className="truncate">{item.title}</span>
                      </Link>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Keyboard shortcuts help */}
      {showHelp && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Keyboard shortcuts">
          <div className="absolute inset-0 bg-black/60" onClick={() => setShowHelp(false)} aria-hidden />
          <div className="relative w-full max-w-md rounded-lg border border-[var(--border)] bg-[var(--surface)] p-6 shadow-2xl animate-fade-in-up">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold">Keyboard shortcuts</h2>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-8 w-8"
                onClick={() => setShowHelp(false)}
                aria-label="Close"
              >
                <X className="h-4 w-4" aria-hidden />
              </Button>
            </div>
            <dl className="space-y-2 text-sm">
              {[
                ["← / →", "Previous / next chapter"],
                ["F", "Toggle fullscreen"],
                ["T", "Cycle theme"],
                ["+ / −", "Font size"],
                ["P", "Toggle auto-scroll"],
                ["?", "This help"],
                ["Esc", "Close panels"],
              ].map(([key, description]) => (
                <div key={key} className="flex items-center justify-between gap-4">
                  <dt className="rounded border border-[var(--border)] px-2 py-0.5 font-mono text-xs">
                    {key}
                  </dt>
                  <dd className="text-[var(--muted-foreground)]">{description}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      )}
    </div>
  );
}
