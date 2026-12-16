import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/modules/auth/session";
import { findNovelByIdOrSlug, isNovelOwner } from "@/modules/novels/authoring";
import { prisma } from "@/server/db/prisma";
import { NovelForm, type NovelFormValues } from "@/components/author/novel-form";
import { ChapterCreateForm } from "@/components/author/chapter-create-form";
import { ChapterDeleteButton } from "@/components/author/chapter-delete-button";
import { ChapterEditor } from "@/components/author/chapter-editor";
import { Badge } from "@/components/ui/badge";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Edit novel",
  description: "Edit a novel and its chapters in the author studio.",
};

export default async function AuthorNovelEditPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const novel = await findNovelByIdOrSlug(id);
  if (!novel || !isNovelOwner(user, novel)) notFound();

  const record = await prisma.novel.findUnique({
    where: { id: novel.id },
    include: { chapters: { where: { deletedAt: null }, orderBy: { number: "asc" } } },
  });
  if (!record) notFound();

  const chapterId = typeof sp.chapter === "string" ? sp.chapter : undefined;
  const selected = record.chapters.find((chapter) => chapter.id === chapterId);

  const values: NovelFormValues = {
    title: record.title,
    synopsis: record.synopsis,
    altTitle: record.altTitle ?? "",
    description: record.description ?? "",
    coverUrl: record.coverUrl ?? "",
    language: record.language,
    isAdult: record.isAdult,
    origin: record.origin,
    status: record.status,
    visibility: record.visibility,
  };

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
      <header className="mb-6">
        <h1 className="font-display text-3xl font-semibold tracking-tight text-foreground">Edit novel</h1>
        <p className="mt-1 text-sm text-[var(--muted-foreground)]">{record.title}</p>
      </header>

      <section className="mb-8 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
        <h2 className="mb-4 font-display text-lg font-semibold text-foreground">Novel details</h2>
        <NovelForm novelId={record.id} initial={values} />
      </section>

      <section className="mb-8 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
        <h2 className="mb-4 font-display text-lg font-semibold text-foreground">Chapters</h2>
        <ChapterCreateForm novelId={record.id} />
        <ol className="mt-4 divide-y divide-[var(--border)] rounded-lg border border-[var(--border)]">
          {record.chapters.map((chapter) => (
            <li key={chapter.id} className="flex items-center gap-3 px-4 py-2.5">
              <Link
                href={`/author/${record.id}/edit?chapter=${chapter.id}`}
                className="min-w-0 flex-1 truncate text-sm text-foreground hover:text-[var(--primary)]"
              >
                {chapter.number}. {chapter.title}
              </Link>
              <Badge variant="muted">{chapter.status}</Badge>
              <ChapterDeleteButton novelId={record.id} chapterId={chapter.id} />
            </li>
          ))}
        </ol>
      </section>

      {selected ? (
        <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
          <h2 className="mb-1 font-display text-lg font-semibold text-foreground">
            Chapter body editor
          </h2>
          <p className="mb-4 text-sm text-[var(--muted-foreground)]">
            Chapter {selected.number} · {selected.title}
          </p>
          <ChapterEditor
            novelId={record.id}
            chapterId={selected.id}
            initialHtml={selected.content}
            initialStatus={selected.status}
          />
        </section>
      ) : null}
    </div>
  );
}
