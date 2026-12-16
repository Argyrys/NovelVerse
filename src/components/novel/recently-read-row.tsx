import Link from "next/link";
import Image from "next/image";
import { BookOpen } from "lucide-react";
import { formatRelativeTime } from "@/lib/format";

type Entry = {
  novel: import("@/modules/novels/types").NovelCardDTO;
  chapterId: string;
  percentage: number;
  updatedAt: Date;
};

/** "Recently read" row — resume where the reader left off. */
export function RecentlyReadRow({ entries }: { entries: Entry[] }) {
  return (
    <div className="mb-12 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
      {entries.map((entry) => (
        <Link
          key={entry.novel.id}
          href={`/read/${entry.chapterId}`}
          className="group flex flex-col overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface)] transition-all hover:-translate-y-1 hover:border-[var(--primary)]"
        >
          <div className="relative aspect-[2/3] w-full bg-[var(--surface-elevated)]">
            {entry.novel.coverUrl ? (
              <Image
                src={entry.novel.coverUrl}
                alt={`${entry.novel.title} cover`}
                fill
                sizes="(max-width: 640px) 45vw, 200px"
                className="object-cover"
                loading="lazy"
              />
            ) : (
              <div className="flex h-full items-center justify-center">
                <BookOpen className="h-8 w-8 text-[var(--muted-foreground)]" aria-hidden />
              </div>
            )}
          </div>
          <div className="flex flex-1 flex-col gap-1.5 p-3">
            <p className="line-clamp-2 text-sm font-medium text-foreground group-hover:text-[var(--primary)]">
              {entry.novel.title}
            </p>
            <div className="mt-auto">
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-elevated)]">
                <div
                  className="h-full rounded-full bg-[var(--primary)]"
                  style={{ width: `${Math.max(2, Math.min(100, entry.percentage))}%` }}
                />
              </div>
              <p className="mt-1.5 text-[11px] text-[var(--muted-foreground)]">
                {Math.round(entry.percentage)}% · {formatRelativeTime(entry.updatedAt)}
              </p>
            </div>
          </div>
        </Link>
      ))}
    </div>
  );
}
