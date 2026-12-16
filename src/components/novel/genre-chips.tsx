import Link from "next/link";
import { Sparkles } from "lucide-react";
import type { GenreWithCount } from "@/modules/novels/queries";
import { formatCompactNumber } from "@/lib/format";

/** Genre discovery chips for the homepage and catalog sidebar. */
export function GenreChips({
  genres,
  activeSlug,
  max,
  className,
}: {
  genres: Array<GenreWithCount>;
  activeSlug?: string;
  max?: number;
  className?: string;
}) {
  const items = max ? genres.slice(0, max) : genres;

  return (
    <div className={`flex flex-wrap gap-2 ${className ?? ""}`}>
      {items.map((genre) => {
        const active = genre.slug === activeSlug;
        return (
          <Link
            key={genre.slug}
            href={`/genres/${genre.slug}`}
            aria-current={active ? "page" : undefined}
            className={`group inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-sm transition-all ${
              active
                ? "border-[var(--primary)] bg-[color-mix(in_srgb,var(--primary)_16%,transparent)] text-[var(--primary)]"
                : "border-[var(--border)] bg-[var(--surface)] text-[var(--muted-foreground)] hover:border-[var(--primary)] hover:text-foreground"
            }`}
          >
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{ backgroundColor: genre.color ?? "var(--primary)" }}
              aria-hidden
            />
            {genre.name}
            <span className="text-xs text-[var(--muted-foreground)]">{formatCompactNumber(genre.novelCount)}</span>
          </Link>
        );
      })}
    </div>
  );
}

/** Large "popular genres" tiles used on the homepage. */
export function GenreTiles({ genres }: { genres: Array<GenreWithCount> }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
      {genres.map((genre) => (
        <Link
          key={genre.slug}
          href={`/genres/${genre.slug}`}
          className="group rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 transition-all hover:-translate-y-0.5 hover:border-[var(--primary)]"
        >
          <div
            className="mb-3 flex h-9 w-9 items-center justify-center rounded-md"
            style={{ backgroundColor: `color-mix(in srgb, ${genre.color ?? "var(--primary)"} 18%, transparent)` }}
          >
            <Sparkles className="h-4 w-4" style={{ color: genre.color ?? "var(--primary)" }} aria-hidden />
          </div>
          <p className="font-display text-sm font-semibold text-foreground group-hover:text-[var(--primary)]">
            {genre.name}
          </p>
          <p className="mt-0.5 text-xs text-[var(--muted-foreground)]">
            {formatCompactNumber(genre.novelCount)} novels
          </p>
        </Link>
      ))}
    </div>
  );
}
