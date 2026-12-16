import { cn } from "@/lib/cn";

/** Animated skeleton placeholder for loading states. */
function Skeleton({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("skeleton-shimmer rounded-md bg-[var(--surface-elevated)]", className)} {...props} />;
}

export { Skeleton };
