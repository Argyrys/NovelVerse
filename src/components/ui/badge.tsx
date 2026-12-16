import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/cn";

const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium tracking-wide transition-colors",
  {
    variants: {
      variant: {
        default: "border-transparent bg-[color-mix(in_srgb,var(--primary)_15%,transparent)] text-[var(--primary)]",
        gold: "border-transparent bg-[color-mix(in_srgb,var(--secondary)_15%,transparent)] text-[var(--secondary)]",
        outline: "border-[var(--border)] bg-transparent text-[var(--muted-foreground)]",
        muted: "border-transparent bg-[var(--surface-elevated)] text-[var(--muted-foreground)]",
        success: "border-transparent bg-[color-mix(in_srgb,var(--success)_12%,transparent)] text-[var(--success)]",
        destructive: "border-transparent bg-[color-mix(in_srgb,var(--destructive)_12%,transparent)] text-[var(--destructive)]",
      },
    },
    defaultVariants: { variant: "default" },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge, badgeVariants };
