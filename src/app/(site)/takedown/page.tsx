import type { Metadata } from "next";
import Link from "next/link";
import { Scale } from "lucide-react";
import { prisma } from "@/server/db/prisma";
import { TakedownForm } from "@/components/takedown/takedown-form";

export const metadata: Metadata = {
  title: "Copyright takedown request",
  description: "File a copyright takedown request with the NovelVerse rights team.",
};

/** Public rights page — no account required to file a takedown request. */
export default async function TakedownPage() {
  const novels = await prisma.novel.findMany({
    where: { deletedAt: null },
    orderBy: { title: "asc" },
    take: 60,
    select: { id: true, title: true },
  });

  return (
    <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
      <header className="mb-6">
        <h1 className="flex items-center gap-2 font-display text-3xl font-semibold tracking-tight text-foreground">
          <Scale className="h-7 w-7 text-[var(--primary)]" aria-hidden /> Copyright takedown request
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-[var(--muted-foreground)]">
          If you own (or represent the owner of) copyrighted material that appears on NovelVerse without
          authorization, file a request here. Every submission is logged, reviewed by an agent and answered
          at the email you provide — nothing is removed automatically, and nothing is ever removed without a
          decision on record.
        </p>
      </header>

      <TakedownForm novels={novels} />

      <section className="mt-8 space-y-3 text-sm text-[var(--muted-foreground)]">
        <h2 className="font-display text-base font-semibold text-foreground">What happens next</h2>
        <ol className="list-decimal space-y-1.5 pl-5">
          <li>Your request lands in the rights queue as <strong className="text-foreground">Received</strong>.</li>
          <li>An agent moves it to <strong className="text-foreground">Under review</strong> and verifies your claim against the source.</li>
          <li>The request is <strong className="text-foreground">Actioned</strong> (content removed or restricted) or <strong className="text-foreground">Rejected</strong>, with a note — and you are notified.</li>
        </ol>
        <p>
          External-reference titles on NovelVerse store metadata and a link back to the authorized source
          only; we never bypass paywalls, anti-bot protections or republish paywalled chapters. Questions?{" "}
          <Link href="/explore" className="text-[var(--primary)] hover:underline">
            Browse the catalog
          </Link>{" "}
          or reply to the confirmation email.
        </p>
      </section>
    </div>
  );
}
