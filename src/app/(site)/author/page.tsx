import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/modules/auth/session";
import { ensureAuthorProfile, listAuthorNovels } from "@/modules/novels/authoring";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";

export const metadata: Metadata = {
  title: "Author studio",
  description: "Your novels, drafts and publishing workflow.",
};

export default async function AuthorStudioPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const authorId = user.authorId ?? (await ensureAuthorProfile(user.id, user.name)).id;
  const novels = await listAuthorNovels(authorId);

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-foreground">Author studio</h1>
          <p className="mt-1 text-sm text-[var(--muted-foreground)]">
            Your novels, drafts and publishing workflow.
          </p>
        </div>
        <Button asChild>
          <Link href="/author/new">New novel</Link>
        </Button>
      </header>

      {novels.length === 0 ? (
        <EmptyState
          title="No novels yet"
          description="Create your first novel to start writing. Drafts stay private until you publish them."
          action={
            <Button asChild>
              <Link href="/author/new">Create a novel</Link>
            </Button>
          }
        />
      ) : (
        <ul className="divide-y divide-[var(--border)] rounded-lg border border-[var(--border)] bg-[var(--surface)]">
          {novels.map((novel) => (
            <li key={novel.id} className="flex items-center gap-4 px-4 py-3">
              <span className="w-8 shrink-0 font-mono text-sm text-[var(--muted-foreground)]">
                {novel.chapters.length}
              </span>
              <Link
                href={`/author/${novel.id}/edit`}
                className="min-w-0 flex-1 truncate text-sm font-medium text-foreground hover:text-[var(--primary)]"
              >
                {novel.title}
              </Link>
              <Badge variant="muted">{novel.status}</Badge>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
