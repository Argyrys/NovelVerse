import { Search } from "lucide-react";

/** GET-based search form — works without client JavaScript. */
export function SearchForm({ className, compact = false }: { className?: string; compact?: boolean }) {
  return (
    <form
      action="/search"
      method="GET"
      role="search"
      className={className}
    >
      <label htmlFor="site-search" className="sr-only">
        Search novels
      </label>
      <div className="relative">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted-foreground)]"
          aria-hidden
        />
        <input
          id="site-search"
          type="search"
          name="q"
          placeholder={compact ? "Search…" : "Search novels, authors, tags…"}
          autoComplete="off"
          className="h-10 w-full rounded-md border border-[var(--border)] bg-[var(--surface)] pl-9 pr-3 text-sm text-foreground placeholder:text-[var(--muted-foreground)] transition-colors focus:border-[var(--primary)] focus:outline-none"
        />
      </div>
    </form>
  );
}
