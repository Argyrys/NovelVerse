import type { Metadata } from "next";
import { NovelCreateForm } from "@/components/author/novel-create-form";

export const metadata: Metadata = {
  title: "New novel",
  description: "Create a novel in the author studio.",
};

export default function AuthorNewPage() {
  return (
    <div className="mx-auto max-w-2xl px-4 py-8 sm:px-6">
      <header className="mb-6">
        <h1 className="font-display text-3xl font-semibold tracking-tight text-foreground">New novel</h1>
        <p className="mt-1 text-sm text-[var(--muted-foreground)]">
          Create a draft. Publish it from the edit page.
        </p>
      </header>
      <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
        <NovelCreateForm />
      </section>
    </div>
  );
}
