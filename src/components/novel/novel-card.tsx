import Link from "next/link";
import Image from "next/image";
import { BookOpen, Star } from "lucide-react";
import type { NovelCardDTO } from "@/modules/novels/types";
import { cn } from "@/lib/cn";
import { formatRating, formatCompactNumber } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { OriginBadge } from "./origin-badge";
import { StatusBadge } from "./status-badge";

/**
 * Reusable novel card used on the homepage, catalog, rankings and search.
 * Every card supports cover, title, author, genres, rating, chapter count,
 * completion status and origin badge.
 */
export function NovelCard({
  novel,
  className,
  showStatus = true,
}: {
  novel: NovelCardDTO;
  className?: string;
  showStatus?: boolean;
}) {
  return (
    <article className={cn("group relative flex flex-col", className)}>
      <Link
        href={`/novels/${novel.slug}`}
        className="relative block overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] transition-all duration-300 group-hover:-translate-y-1 group-hover:border-[var(--primary)] group-hover:shadow-[0_16px_40px_-24px_rgba(155,123,255,0.65)]"
        aria-label={`${novel.title} — view details`}
      >
        <div className="relative aspect-[2/3] w-full">
          {novel.coverUrl ? (
            <Image
              src={novel.coverUrl}
              alt={`${novel.title} cover`}
              fill
              sizes="(max-width: 640px) 45vw, (max-width: 1024px) 25vw, 200px"
              className="object-cover transition-transform duration-500 group-hover:scale-[1.04]"
              loading="lazy"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-[var(--surface)]">
              <BookOpen className="h-10 w-10 text-[var(--muted-foreground)]" aria-hidden />
            </div>
          )}
          <div className="pointer-events-none absolute inset-0 bg-linear-to-t from-black/70 via-transparent to-transparent" />
          <div className="absolute left-2 top-2 flex flex-wrap gap-1">
            <OriginBadge origin={novel.origin} />
          </div>
          {showStatus && (
            <div className="absolute bottom-2 left-2">
              <StatusBadge status={novel.status} />
            </div>
          )}
        </div>
      </Link>

      <div className="mt-3 flex flex-1 flex-col gap-1.5">
        <Link
          href={`/novels/${novel.slug}`}
          className="line-clamp-2 font-display text-[0.95rem] font-semibold leading-snug text-foreground transition-colors group-hover:text-[var(--primary)]"
        >
          {novel.title}
        </Link>

        {novel.author ? (
          <Link
            href={`/authors/${novel.author.slug}`}
            className="truncate text-xs text-[var(--muted-foreground)] transition-colors hover:text-[var(--secondary)]"
          >
            {novel.author.penName}
          </Link>
        ) : null}

        {novel.genres.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {novel.genres.slice(0, 2).map((genre) => (
              <Link key={genre.slug} href={`/genres/${genre.slug}`}>
                <Badge variant="muted" className="hover:border-[var(--primary)] hover:text-[var(--primary)]">
                  {genre.name}
                </Badge>
              </Link>
            ))}
          </div>
        )}

        <div className="mt-auto flex items-center gap-3 pt-1 text-xs text-[var(--muted-foreground)]">
          <span className="inline-flex items-center gap-1" title={`${novel.ratingCount} ratings`}>
            <Star className="h-3.5 w-3.5 fill-[var(--secondary)] text-[var(--secondary)]" aria-hidden />
            {formatRating(novel.ratingAvg)}
            <span className="text-[var(--muted-foreground)]">({formatCompactNumber(novel.ratingCount)})</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <BookOpen className="h-3.5 w-3.5" aria-hidden />
            {formatCompactNumber(novel.chapterCount)}
          </span>
        </div>
      </div>
    </article>
  );
}
