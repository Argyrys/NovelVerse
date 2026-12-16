import { novelOriginSchema, novelSortSchema, novelStatusSchema } from "@/modules/novels/schema";
import { listGenres } from "@/modules/novels/queries";
import { firstParam } from "@/lib/search-params";
import { X } from "lucide-react";

const STATUS_LABELS: Record<string, string> = {
  ONGOING: "Ongoing",
  COMPLETED: "Completed",
  HIATUS: "Hiatus",
  DROPPED: "Dropped",
};

const ORIGIN_LABELS: Record<string, string> = {
  ORIGINAL: "Original",
  LICENSED: "Licensed",
  AUTHORIZED_IMPORT: "Authorized import",
  EXTERNAL_REFERENCE: "External reference",
};

const SORT_LABELS: Record<string, string> = {
  TRENDING: "Trending",
  LATEST: "Recently updated",
  POPULAR: "Most popular",
  RATING: "Highest rated",
  NEWEST: "Newest",
  WORDS: "Longest",
};

function Select({
  name,
  label,
  value,
  options,
}: {
  name: string;
  label: string;
  value?: string;
  options: Array<{ value: string; label: string }>;
}) {
  return (
    <div>
      <label htmlFor={`filter-${name}`} className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
        {label}
      </label>
      <select
        id={`filter-${name}`}
        name={name}
        defaultValue={value ?? ""}
        className="h-10 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 text-sm text-foreground focus:border-[var(--primary)] focus:outline-none"
      >
        <option value="">Any</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}

/**
 * GET-based catalog filter panel. Works without client JavaScript; the page
 * re-queries the server with the selected filters.
 */
export async function CatalogFilters({
  params,
  hideSort = false,
  hideQuery = false,
  action = "/explore",
}: {
  params: Record<string, string | string[] | undefined>;
  hideSort?: boolean;
  hideQuery?: boolean;
  action?: string;
}) {
  const genres = await listGenres();
  const current = {
    q: firstParam(params.q) ?? "",
    genre: firstParam(params.genre) ?? "",
    status: firstParam(params.status) ?? "",
    origin: firstParam(params.origin) ?? "",
    language: firstParam(params.language) ?? "",
    sort: firstParam(params.sort) ?? "",
  };
  const hasFilters = !!(current.q || current.genre || current.status || current.origin || current.language);

  return (
    <form method="GET" action={action} className="space-y-4">
      {hideSort ? <input type="hidden" name="sort" value={current.sort} /> : null}

      {!hideQuery && (
        <div>
          <label htmlFor="filter-q" className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
            Search
          </label>
          <input
            id="filter-q"
            type="search"
            name="q"
            defaultValue={current.q}
            placeholder="Title, author, synopsis…"
            className="h-10 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 text-sm text-foreground placeholder:text-[var(--muted-foreground)] focus:border-[var(--primary)] focus:outline-none"
          />
        </div>
      )}

      <Select
        name="genre"
        label="Genre"
        value={current.genre}
        options={genres.map((genre) => ({ value: genre.slug, label: genre.name }))}
      />

      <Select
        name="status"
        label="Status"
        value={current.status}
        options={novelStatusSchema.options.map((value) => ({ value, label: STATUS_LABELS[value] ?? value }))}
      />

      <Select
        name="origin"
        label="Origin"
        value={current.origin}
        options={novelOriginSchema.options.map((value) => ({ value, label: ORIGIN_LABELS[value] ?? value }))}
      />

      {!hideSort && (
        <Select
          name="sort"
          label="Sort by"
          value={current.sort}
          options={novelSortSchema.options.map((value) => ({ value, label: SORT_LABELS[value] ?? value }))}
        />
      )}

      <div className="flex gap-2 pt-1">
        <button
          type="submit"
          className="h-10 flex-1 rounded-md bg-[var(--primary)] text-sm font-medium text-[var(--primary-foreground)] transition-colors hover:bg-[color-mix(in_srgb,var(--primary)_88%,white)]"
        >
          Apply filters
        </button>
        {hasFilters ? (
          <a
            href="/explore"
            className="inline-flex h-10 items-center justify-center gap-1 rounded-md border border-[var(--border)] px-3 text-sm text-[var(--muted-foreground)] transition-colors hover:text-foreground"
          >
            <X className="h-4 w-4" aria-hidden /> Clear
          </a>
        ) : null}
      </div>
    </form>
  );
}
