import { Star } from "lucide-react";
import { cn } from "@/lib/cn";
import { formatRating } from "@/lib/format";

/** Compact star rating with optional count. */
export function Rating({
  value,
  count,
  className,
  size = "sm",
}: {
  value: number;
  count?: number;
  className?: string;
  size?: "sm" | "md";
}) {
  return (
    <span
      className={cn("inline-flex items-center gap-1.5", className)}
      title={count !== undefined ? `${formatRating(value)} from ${count} ratings` : undefined}
    >
      <Star
        className={cn(
          "fill-[var(--secondary)] text-[var(--secondary)]",
          size === "sm" ? "h-3.5 w-3.5" : "h-5 w-5",
        )}
        aria-hidden
      />
      <span className={cn("font-medium text-foreground", size === "sm" ? "text-xs" : "text-sm")}>
        {formatRating(value)}
      </span>
      {count !== undefined && (
        <span className={cn("text-[var(--muted-foreground)]", size === "sm" ? "text-xs" : "text-sm")}>
          ({count})
        </span>
      )}
    </span>
  );
}
