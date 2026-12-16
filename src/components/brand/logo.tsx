import Link from "next/link";
import { cn } from "@/lib/cn";

/** NovelVerse brand mark + wordmark. */
export function Logo({ className, compact = false }: { className?: string; compact?: boolean }) {
  return (
    <Link
      href="/"
      className={cn("group inline-flex items-center gap-2.5 focus-visible:outline-none", className)}
      aria-label="NovelVerse home"
    >
      <span className="relative flex h-9 w-9 items-center justify-center rounded-md border border-[var(--border)] bg-[var(--surface)] transition-colors group-hover:border-[var(--primary)]">
        <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden>
          <path
            d="M4 5.5A2.5 2.5 0 0 1 6.5 3H12v16H6.5A2.5 2.5 0 0 0 4 21.5V5.5Z"
            fill="var(--primary)"
            opacity="0.9"
          />
          <path
            d="M20 5.5A2.5 2.5 0 0 0 17.5 3H12v16h5.5a2.5 2.5 0 0 1 2.5 2.5V5.5Z"
            fill="var(--secondary)"
            opacity="0.85"
          />
        </svg>
      </span>
      {!compact && (
        <span className="flex flex-col leading-none">
          <span className="font-display text-lg font-semibold tracking-tight text-foreground">
            Novel<span className="text-[var(--primary)]">Verse</span>
          </span>
          <span className="text-[10px] uppercase tracking-[0.18em] text-[var(--muted-foreground)]">
            Read · Discover · Create
          </span>
        </span>
      )}
    </Link>
  );
}
