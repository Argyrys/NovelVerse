import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, BookOpen } from "lucide-react";
import { ApiError } from "@/server/api/http";
import { getCurrentUser } from "@/modules/auth/session";
import { getTranslationWorkspace } from "@/modules/translations/queries";
import { languageLabel } from "@/modules/translations/languages";
import { isRichText, sanitizeRichText } from "@/modules/novels/content";
import { formatWordCount } from "@/lib/format";
import { TranslationWorkspace } from "@/components/translation/translation-workspace";
import { GlossaryPanel } from "@/components/translation/glossary-panel";

export const metadata: Metadata = {
  title: "Translate chapter",
  description: "Draft and review a chapter translation side by side with the source.",
};

type Props = { params: Promise<{ id: string; chapterId: string }> };

export default async function TranslationChapterPage({ params }: Props) {
  const { id, chapterId } = await params;
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  let workspace;
  try {
    workspace = await getTranslationWorkspace(id, chapterId, user);
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) notFound();
    throw err;
  }

  const { chapter, translation } = workspace;
  const sourceHtml = isRichText(chapter.content) ? sanitizeRichText(chapter.content) : null;
  const sourceParagraphs = chapter.content
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean);

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <nav className="mb-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--muted-foreground)]">
        <Link href="/translate" className="hover:text-[var(--primary)]">
          Translation workspace
        </Link>
        <span aria-hidden>/</span>
        <Link href={`/translate/${translation.id}`} className="hover:text-[var(--primary)]">
          {translation.title}
        </Link>
        <span aria-hidden>/</span>
        <span className="text-foreground">
          Ch. {chapter.number}: {chapter.title}
        </span>
      </nav>

      <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-semibold tracking-tight text-foreground">
            Chapter {chapter.number}: {chapter.title}
          </h1>
          <p className="mt-1 flex flex-wrap items-center gap-x-3 text-sm text-[var(--muted-foreground)]">
            <Link
              href={`/novels/${translation.novelSlug}`}
              className="inline-flex items-center gap-1.5 hover:text-[var(--primary)]"
            >
              <BookOpen className="h-3.5 w-3.5" aria-hidden /> {translation.novelTitle}
            </Link>
            <span>
              {languageLabel(translation.sourceLanguage)} → {languageLabel(translation.targetLanguage)}
            </span>
          </p>
        </div>
        <Link
          href={`/translate/${translation.id}`}
          className="inline-flex items-center gap-1.5 text-sm text-[var(--muted-foreground)] hover:text-[var(--primary)]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden /> Back to project
        </Link>
      </header>

      <div className="grid gap-6 lg:grid-cols-[360px_1fr]">
        {/* Source column */}
        <aside className="space-y-4">
          <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
                Original · {languageLabel(translation.sourceLanguage)}
              </span>
              <span className="text-xs text-[var(--muted-foreground)]">
                {formatWordCount(chapter.wordCount)}
              </span>
            </div>
            <h2 className="mt-2 text-sm font-medium text-foreground">{chapter.title}</h2>
            <div className="nv-prose mt-3 max-h-[60vh] overflow-y-auto text-sm leading-relaxed text-[var(--muted-foreground)]">
              {sourceHtml !== null ? (
                <div dangerouslySetInnerHTML={{ __html: sourceHtml }} />
              ) : (
                sourceParagraphs.map((paragraph, index) => (
                  <p key={index} className="mb-3">
                    {paragraph}
                  </p>
                ))
              )}
            </div>
          </div>

          {workspace.glossary.length > 0 ? (
            <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4">
              <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
                Glossary
              </h2>
              <GlossaryPanel
                translationId={translation.id}
                entries={workspace.glossary}
                editable={false}
              />
            </div>
          ) : null}
        </aside>

        {/* Editor column */}
        <TranslationWorkspace workspace={workspace} />
      </div>
    </div>
  );
}
