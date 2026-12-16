import Link from "next/link";
import Image from "next/image";
import { ArrowRight, BookOpen, Clock, Star } from "lucide-react";
import type { NovelCardDTO } from "@/modules/novels/types";
import { OriginBadge } from "./origin-badge";
import { StatusBadge } from "./status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatCompactNumber, formatRating, formatRelativeTime } from "@/lib/format";

/** Featured novel hero — the editorial centerpiece of the homepage. */
export function FeaturedHero({ novel, startHref }: { novel: NovelCardDTO; startHref?: string | null }) {
  return (
    <section className="relative overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)]">
      <div className="absolute inset-0">
        {novel.coverUrl ? (
          <Image
            src={novel.coverUrl}
            alt=""
            fill
            priority
            sizes="100vw"
            className="object-cover object-center opacity-25"
          />
        ) : null}
        <div className="absolute inset-0 bg-[linear-gradient(100deg,var(--background)_28%,color-mix(in_srgb,var(--background)_70%,transparent)_60%,transparent_100%)]" />
      </div>

      <div className="relative grid gap-6 p-6 sm:p-10 lg:grid-cols-[220px_1fr] lg:items-end">
        <div className="mx-auto w-40 overflow-hidden rounded-lg border border-[var(--border)] shadow-2xl shadow-black/60 sm:w-48 lg:mx-0 lg:w-full">
          <div className="relative aspect-[2/3] w-full bg-[var(--surface-elevated)]">
            {novel.coverUrl ? (
              <Image src={novel.coverUrl} alt={`${novel.title} cover`} fill sizes="220px" className="object-cover" priority />
            ) : (
              <div className="flex h-full items-center justify-center">
                <BookOpen className="h-10 w-10 text-[var(--muted-foreground)]" aria-hidden />
              </div>
            )}
          </div>
        </div>

        <div className="max-w-2xl">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <OriginBadge origin={novel.origin} />
            <StatusBadge status={novel.status} />
            <Badge variant="outline" className="text-[10px] uppercase tracking-wider">
              Featured
            </Badge>
          </div>

          <h1 className="font-display text-3xl font-semibold leading-tight tracking-tight text-foreground text-balance sm:text-4xl lg:text-5xl">
            {novel.title}
          </h1>

          {novel.author ? (
            <Link
              href={`/authors/${novel.author.slug}`}
              className="mt-2 inline-block text-sm text-[var(--secondary)] transition-colors hover:text-[var(--primary)]"
            >
              by {novel.author.penName}
            </Link>
          ) : null}

          <p className="mt-4 line-clamp-3 max-w-xl text-sm leading-relaxed text-[var(--muted-foreground)] sm:text-base">
            {novel.synopsis}
          </p>

          <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-[var(--muted-foreground)]">
            <span className="inline-flex items-center gap-1.5">
              <Star className="h-4 w-4 fill-[var(--secondary)] text-[var(--secondary)]" aria-hidden />
              <strong className="text-foreground">{formatRating(novel.ratingAvg)}</strong>
              <span>({formatCompactNumber(novel.ratingCount)})</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <BookOpen className="h-4 w-4" aria-hidden />
              {formatCompactNumber(novel.chapterCount)} chapters
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Clock className="h-4 w-4" aria-hidden />
              Updated {formatRelativeTime(novel.lastChapterAt ?? novel.publishedAt)}
            </span>
          </div>

          <div className="mt-6 flex flex-wrap gap-3">
            <Button asChild size="lg">
              <Link href={startHref ?? `/novels/${novel.slug}`}>
                <BookOpen className="h-4 w-4" aria-hidden />
                {startHref ? "Continue reading" : "Start reading"}
              </Link>
            </Button>
            <Button asChild variant="outline" size="lg">
              <Link href={`/novels/${novel.slug}`}>
                View details <ArrowRight className="h-4 w-4" aria-hidden />
              </Link>
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}
