import type { NovelCardDTO } from "@/modules/novels/types";
import { NovelGrid } from "./novel-grid";
import { SectionHeader } from "./section-header";
import { EmptyState } from "@/components/ui/empty-state";

/** Homepage/catalog section: header + card grid with an empty state. */
export function NovelSection({
  title,
  href,
  description,
  novels,
  emptyTitle = "Nothing here yet",
  emptyDescription = "New stories will appear here soon.",
  actionLabel,
}: {
  title: string;
  href?: string;
  description?: string;
  novels: NovelCardDTO[];
  emptyTitle?: string;
  emptyDescription?: string;
  actionLabel?: string;
}) {
  return (
    <section className="mb-12">
      <SectionHeader title={title} href={href} description={description} actionLabel={actionLabel} />
      {novels.length > 0 ? (
        <NovelGrid novels={novels} />
      ) : (
        <EmptyState title={emptyTitle} description={emptyDescription} />
      )}
    </section>
  );
}
