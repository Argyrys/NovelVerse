import type { NovelCardDTO } from "@/modules/novels/types";
import { NovelCard } from "./novel-card";
import { cn } from "@/lib/cn";

/** Responsive grid of novel cards with consistent gutters. */
export function NovelGrid({
  novels,
  className,
  cardClassName,
}: {
  novels: NovelCardDTO[];
  className?: string;
  cardClassName?: string;
}) {
  return (
    <div
      className={cn(
        "grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6",
        className,
      )}
    >
      {novels.map((novel) => (
        <NovelCard key={novel.id} novel={novel} className={cardClassName} />
      ))}
    </div>
  );
}
