import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, BookOpen, Layers } from "lucide-react";
import { ApiError } from "@/server/api/http";
import { getCurrentUser } from "@/modules/auth/session";
import { getTranslationDetail, listTranslationChapters } from "@/modules/translations/queries";
import { languageLabel } from "@/modules/translations/languages";
import { translationProgress } from "@/modules/translations/workflow";
import { formatWordCount } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { GlossaryPanel } from "@/components/translation/glossary-panel";
import { TranslationDelete } from "@/components/translation/translation-delete";
import { TranslationStatusBadge } from "@/components/translation/translation-status-badge";

export const metadata: Metadata = {
  title: "Translation project",
  description: "Chapters, glossary and workflow for a novel translation.",
};

type Props = { params: Promise<{ id: string }> };

function actionLabel(
  status: string | null,
  canReview: boolean,
): string {
  if (!status) return "Translate";
  if (status === "IN_REVIEW" && canReview) return "Review";
  if (status === "PUBLISHED") return "View";
  return "Open";
}

export default async function TranslationDetailPage({ params }: Props) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  let detail;
  try {
    detail = await getTranslationDetail(id, user);
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) notFound();
    throw err;
  }

  const chapters = await listTranslationChapters(id, user);
  const progress = translationProgress(detail.stats);
  const { stats, permissions } = detail;

  const countChips = [
    { label: "published", value: stats.published },
    { label: "in review", value: stats.inReview },
    { label: "approved", value: stats.approved },
    { label: "draft", value: stats.draft },
    { label: "rejected", value: stats.rejected },
  ].filter((chip) => chip.value > 0);

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <nav className="mb-4 text-xs text-[var(--muted-foreground)]">
        <Link href="/translate" className="inline-flex items-center gap-1 hover:text-[var(--primary)]">
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden /> Translation workspace
        </Link>
      </nav>

      {/* Header */}
      <header className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline">
                {languageLabel(detail.sourceLanguage)} → {languageLabel(detail.targetLanguage)}
              </Badge>
              <Badge variant="muted">{detail.type === "MACHINE" ? "Machine-assisted" : "Human"}</Badge>
              <TranslationStatusBadge status={detail.status} />
            </div>
            <h1 className="mt-3 font-display text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
              {detail.title}
            </h1>
            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-[var(--muted-foreground)]">
              <Link
                href={`/novels/${detail.novel.slug}`}
                className="inline-flex items-center gap-1.5 text-[var(--secondary)] hover:text-[var(--primary)]"
              >
                <BookOpen className="h-3.5 w-3.5" aria-hidden /> {detail.novel.title}
              </Link>
              {detail.createdByName ? <span>started by {detail.createdByName}</span> : null}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {permissions.canDelete ? <TranslationDelete translationId={detail.id} /> : null}
          </div>
        </div>

        {/* Progress */}
        <div className="mt-5">
          <div className="flex items-center justify-between text-xs text-[var(--muted-foreground)]">
            <span className="inline-flex items-center gap-1.5">
              <Layers className="h-3.5 w-3.5" aria-hidden /> {stats.published} of {stats.total}{" "}
              chapters published
            </span>
            <span>{progress}%</span>
          </div>
          <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-[var(--surface-elevated)]">
            <div
              className="h-full rounded-full bg-[var(--primary)] transition-[width]"
              style={{ width: `${progress}%` }}
            />
          </div>
          {countChips.length > 0 ? (
            <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-[var(--muted-foreground)]">
              {countChips.map((chip) => (
                <span key={chip.label}>
                  <span className="text-foreground">{chip.value}</span> {chip.label}
                </span>
              ))}
            </div>
          ) : null}
        </div>
      </header>

      {/* Chapters */}
      <section className="mt-6">
        <h2 className="mb-3 font-display text-lg font-semibold text-foreground">Chapters</h2>
        {chapters.length === 0 ? (
          <EmptyState
            title="No chapters available"
            description="Published chapters of the novel appear here for translation."
          />
        ) : (
          <ol className="divide-y divide-[var(--border)] rounded-lg border border-[var(--border)] bg-[var(--surface)]">
            {chapters.map((row) => (
              <li key={row.chapterId} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <span className="w-8 shrink-0 text-right font-mono text-xs text-[var(--muted-foreground)]">
                  {row.number}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm text-foreground">{row.title}</p>
                  <p className="truncate text-xs text-[var(--muted-foreground)]">
                    {row.translation
                      ? `Translated: ${row.translation.title || row.title} · ${formatWordCount(row.translation.wordCount)}`
                      : "Not translated yet"}
                  </p>
                </div>
                {row.status !== "PUBLISHED" ? (
                  <Badge variant="muted" className="shrink-0 text-[10px] uppercase">
                    source {row.status.toLowerCase()}
                  </Badge>
                ) : null}
                {row.translation ? (
                  <TranslationStatusBadge
                    status={row.translation.status}
                    className="shrink-0"
                  />
                ) : null}
                <Link
                  href={`/translate/${detail.id}/chapters/${row.chapterId}`}
                  className="shrink-0 text-sm font-medium text-[var(--primary)] hover:underline"
                >
                  {actionLabel(row.translation?.status ?? null, permissions.canReview)}
                </Link>
              </li>
            ))}
          </ol>
        )}
      </section>

      {/* Glossary */}
      <section className="mt-6 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-5">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="font-display text-lg font-semibold text-foreground">Glossary</h2>
          <span className="text-xs text-[var(--muted-foreground)]">
            {detail.glossary?.entries.length ?? 0} terms
          </span>
        </div>
        <GlossaryPanel
          translationId={detail.id}
          entries={detail.glossary?.entries ?? []}
          editable={permissions.canEdit}
        />
      </section>
    </div>
  );
}
