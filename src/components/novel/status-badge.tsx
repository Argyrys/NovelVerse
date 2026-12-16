import { Badge } from "@/components/ui/badge";
import type { NovelStatus } from "@/modules/novels/types";
import { cn } from "@/lib/cn";

const STATUS_META: Record<NovelStatus, { label: string; className: string }> = {
  DRAFT: { label: "Draft", className: "text-[var(--muted-foreground)]" },
  ONGOING: { label: "Ongoing", className: "text-[var(--success)]" },
  COMPLETED: { label: "Completed", className: "text-[var(--secondary)]" },
  HIATUS: { label: "Hiatus", className: "text-[var(--warning)]" },
  DROPPED: { label: "Dropped", className: "text-[var(--destructive)]" },
};

export function StatusBadge({ status, className }: { status: NovelStatus; className?: string }) {
  const meta = STATUS_META[status];
  return (
    <Badge
      variant="muted"
      className={cn("bg-[color-mix(in_srgb,var(--background)_75%,transparent)] backdrop-blur-sm", meta.className, className)}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden />
      {meta.label}
    </Badge>
  );
}

export function statusLabel(status: NovelStatus): string {
  return STATUS_META[status].label;
}
