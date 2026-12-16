import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/cn";
import type { TranslationStatusValue } from "@/modules/translations/workflow";

const STYLES: Record<
  TranslationStatusValue,
  { label: string; className: string }
> = {
  DRAFT: { label: "Draft", className: "border-[var(--border)] bg-transparent text-[var(--muted-foreground)]" },
  IN_PROGRESS: { label: "In progress", className: "border-[var(--border)] bg-transparent text-[var(--muted-foreground)]" },
  IN_REVIEW: {
    label: "In review",
    className: "border-transparent bg-[color-mix(in_srgb,var(--secondary)_15%,transparent)] text-[var(--secondary)]",
  },
  APPROVED: {
    label: "Approved",
    className: "border-transparent bg-[color-mix(in_srgb,var(--primary)_15%,transparent)] text-[var(--primary)]",
  },
  PUBLISHED: {
    label: "Published",
    className: "border-transparent bg-[color-mix(in_srgb,var(--success)_12%,transparent)] text-[var(--success)]",
  },
  REJECTED: {
    label: "Rejected",
    className: "border-transparent bg-[color-mix(in_srgb,var(--destructive)_12%,transparent)] text-[var(--destructive)]",
  },
};

/** Badge for a translation/chapter-translation workflow status. */
export function TranslationStatusBadge({
  status,
  className,
}: {
  status: TranslationStatusValue;
  className?: string;
}) {
  const style = STYLES[status];
  return (
    <Badge variant="outline" className={cn(style.className, className)}>
      {style.label}
    </Badge>
  );
}

export function translationStatusLabel(status: TranslationStatusValue): string {
  return STYLES[status].label;
}
