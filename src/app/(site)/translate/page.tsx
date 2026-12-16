import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Languages } from "lucide-react";
import { getCurrentUser } from "@/modules/auth/session";
import { canCreateTranslation } from "@/modules/translations/permissions";
import { listTranslations } from "@/modules/translations/queries";
import { translationListQuerySchema } from "@/modules/translations/schema";
import { languageLabel } from "@/modules/translations/languages";
import { parseSearchParams, withParams } from "@/lib/search-params";
import { formatRelativeTime } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Pagination } from "@/components/novel/pagination";
import { TranslationCreate } from "@/components/translation/translation-create";
import { TranslationStatusBadge } from "@/components/translation/translation-status-badge";

export const metadata: Metadata = {
  title: "Translation workspace",
  description: "Start and manage novel translations, drafts and reviews.",
};

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const SCOPES = [
  { key: "all", label: "All" },
  { key: "review", label: "In review" },
  { key: "mine", label: "Mine" },
] as const;

export default async function TranslatePage({ searchParams }: Props) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const sp = await searchParams;
  const query = parseSearchParams(translationListQuerySchema, sp) ?? translationListQuerySchema.parse({});
  const canCreate = canCreateTranslation(user);
  const result = await listTranslations(query, user);
  const activeScope = query.scope;

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 font-display text-3xl font-semibold tracking-tight text-foreground">
            <Languages className="h-7 w-7 text-[var(--primary)]" aria-hidden /> Translation
            workspace
          </h1>
          <p className="mt-1 text-sm text-[var(--muted-foreground)]">
            Draft, review and publish translations of novels you work on.
          </p>
        </div>
        {canCreate ? <TranslationCreate /> : null}
      </header>

      {canCreate ? null : (
        <p className="mb-6 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-sm text-[var(--muted-foreground)]">
          Translations are started by translators and admins — or by authors for their own
          novels. You will see any project you create here.
        </p>
      )}

      {/* Scope filters */}
      <nav className="mb-4 flex gap-1" aria-label="Filter translations">
        {SCOPES.map((scope) => (
          <Link
            key={scope.key}
            href={withParams("/translate", { scope: scope.key, page: null }, sp)}
            className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
              activeScope === scope.key
                ? "bg-[var(--surface-elevated)] text-foreground"
                : "text-[var(--muted-foreground)] hover:bg-[var(--surface)] hover:text-foreground"
            }`}
          >
            {scope.label}
          </Link>
        ))}
      </nav>

      {result.items.length === 0 ? (
        <EmptyState
          title={activeScope === "review" ? "Nothing in review" : "No translations yet"}
          description={
            activeScope === "review"
              ? "Chapters submitted for review will appear here."
              : canCreate
                ? "Start a translation to begin drafting chapters in another language."
                : "Projects you are given access to will appear here."
          }
          action={
            canCreate ? (
              <Button asChild>
                <Link href="/explore">Find a novel</Link>
              </Button>
            ) : undefined
          }
        />
      ) : (
        <>
          <ul className="divide-y divide-[var(--border)] rounded-lg border border-[var(--border)] bg-[var(--surface)]">
            {result.items.map((item) => (
              <li key={item.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <Link
                    href={`/translate/${item.id}`}
                    className="block truncate text-sm font-medium text-foreground hover:text-[var(--primary)]"
                  >
                    {item.title}
                  </Link>
                  <p className="mt-0.5 truncate text-xs text-[var(--muted-foreground)]">
                    {item.novel.title} · {languageLabel(item.sourceLanguage)} →{" "}
                    {languageLabel(item.targetLanguage)}
                    {item.createdByName ? ` · by ${item.createdByName}` : ""}
                  </p>
                </div>

                <div className="hidden w-32 shrink-0 sm:block">
                  <div className="h-1.5 overflow-hidden rounded-full bg-[var(--surface-elevated)]">
                    <div
                      className="h-full rounded-full bg-[var(--primary)]"
                      style={{
                        width: `${
                          item.stats.total
                            ? Math.round((item.stats.published / item.stats.total) * 100)
                            : 0
                        }%`,
                      }}
                    />
                  </div>
                  <p className="mt-1 text-[11px] text-[var(--muted-foreground)]">
                    {item.stats.published}/{item.stats.total} published · updated{" "}
                    {formatRelativeTime(item.updatedAt)}
                  </p>
                </div>

                {item.type === "MACHINE" ? (
                  <Badge variant="muted" className="hidden shrink-0 sm:inline-flex">
                    MTL
                  </Badge>
                ) : null}
                <TranslationStatusBadge status={item.status} className="shrink-0" />
                <Link
                  href={`/translate/${item.id}`}
                  className="shrink-0 text-sm font-medium text-[var(--primary)] hover:underline"
                >
                  Open
                </Link>
              </li>
            ))}
          </ul>
          <Pagination meta={result.meta} params={sp} basePath="/translate" />
        </>
      )}
    </div>
  );
}
