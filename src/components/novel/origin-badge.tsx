import { Badge } from "@/components/ui/badge";
import type { NovelOrigin } from "@/modules/novels/types";
import { cn } from "@/lib/cn";

const LABELS: Record<NovelOrigin, { label: string; hint: string; className: string }> = {
  ORIGINAL: {
    label: "Original",
    hint: "Written and published on NovelVerse",
    className:
      "border-transparent bg-[color-mix(in_srgb,var(--secondary)_90%,black)] text-[#1a1408]",
  },
  LICENSED: {
    label: "Licensed",
    hint: "Republished with a license from the rights holder",
    className: "border-transparent bg-[color-mix(in_srgb,var(--primary)_90%,black)] text-[#120c26]",
  },
  AUTHORIZED_IMPORT: {
    label: "Authorized",
    hint: "Imported with explicit permission from the source",
    className: "border-transparent bg-[color-mix(in_srgb,var(--success)_88%,black)] text-[#06281a]",
  },
  EXTERNAL_REFERENCE: {
    label: "External",
    hint: "Metadata only — read at the original source",
    className: "border-[var(--border)] bg-[var(--background)] text-[var(--muted-foreground)]",
  },
};

/** Origin badge: makes the content licensing basis explicit everywhere. */
export function OriginBadge({
  origin,
  className,
  ...props
}: { origin: NovelOrigin; className?: string } & React.HTMLAttributes<HTMLSpanElement>) {
  const meta = LABELS[origin];
  return (
    <Badge variant="outline" className={cn("text-[10px] uppercase tracking-wider", meta.className, className)} title={meta.hint} {...props}>
      {meta.label}
    </Badge>
  );
}

export function originHint(origin: NovelOrigin): string {
  return LABELS[origin].hint;
}
