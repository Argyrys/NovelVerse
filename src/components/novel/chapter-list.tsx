import Link from "next/link";
import { Check } from "lucide-react";
import type { ChapterSummaryDTO } from "@/modules/novels/types";
import { formatDate, formatWordCount } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/cn";

/**
 * Chapter listing for the novel detail page. Each row links straight into
 * the reader. When the reader has saved progress, chapters before their
 * current one are marked as read and the current chapter is highlighted.
 *
 * When a translation edition is selected (`lang`), rows link with ?lang= and
 * chapters without a published translation render as muted non-links.
 */
export function ChapterList({
  chapters,
  currentChapterId,
  progress,
  lang,
  translated,
}: {
  chapters: ChapterSummaryDTO[];
  currentChapterId?: string;
  /** The reader's saved position in this novel (null for guests/no progress). */
  progress?: { number: number; percentage: number } | null;
  /** Selected translation edition (language code) — links carry ?lang=. */
  lang?: string | null;
  /** chapterId → translated title for chapters published in `lang`. */
  translated?: Record<string, string>;
}) {
  return (
    <ol className="divide-y divide-[var(--border)] rounded-lg border border-[var(--border)] bg-[var(--surface)]">
      {chapters.map((chapter) => {
        const isCurrent = progress
          ? chapter.number === progress.number
          : chapter.id === currentChapterId;
        const isRead = !!progress && chapter.number < progress.number;
        const translatedTitle = lang ? translated?.[chapter.id] : undefined;
        const isUntranslated = !!lang && translatedTitle === undefined;
        const title = translatedTitle ?? chapter.title;
        const href = `/read/${chapter.id}${lang ? `?lang=${lang}` : ""}`;

        const body = (
          <>
            <span className="w-8 shrink-0 text-right font-mono text-xs text-[var(--muted-foreground)]">
              {chapter.number}
            </span>
            <span className="min-w-0 flex-1 truncate text-sm text-foreground">{title}</span>
            {isCurrent && progress ? (
              <Badge className="shrink-0 text-[10px]">
                {Math.round(progress.percentage)}% here
              </Badge>
            ) : isRead ? (
              <Check
                className="h-3.5 w-3.5 shrink-0 text-[var(--primary)]"
                aria-label="Read"
                role="img"
              />
            ) : null}
            {isUntranslated ? (
              <Badge variant="muted" className="shrink-0 text-[10px] uppercase">
                untranslated
              </Badge>
            ) : (
              <span className="hidden shrink-0 text-xs text-[var(--muted-foreground)] sm:block">
                {formatWordCount(chapter.wordCount)}
              </span>
            )}
            <span className="hidden shrink-0 text-xs text-[var(--muted-foreground)] md:block">
              {formatDate(chapter.publishedAt)}
            </span>
            {chapter.status !== "PUBLISHED" ? (
              <Badge variant="muted" className="shrink-0 text-[10px] uppercase">
                {chapter.status.toLowerCase()}
              </Badge>
            ) : null}
          </>
        );

        if (isUntranslated) {
          return (
            <li key={chapter.id} className="flex items-center gap-3 px-4 py-3 opacity-60">
              {body}
            </li>
          );
        }

        return (
          <li key={chapter.id}>
            <Link
              href={href}
              aria-current={isCurrent ? "page" : undefined}
              className={cn(
                "flex items-center gap-3 px-4 py-3 transition-colors hover:bg-[var(--surface-elevated)]",
                isCurrent && "bg-[color-mix(in_srgb,var(--primary)_10%,transparent)]",
              )}
            >
              {body}
            </Link>
          </li>
        );
      })}
    </ol>
  );
}
