"use client";

import { useState } from "react";
import { Star } from "lucide-react";
import { cn } from "@/lib/cn";

/** Static star display for a rating value. */
export function StarDisplay({
  value,
  size = "sm",
  className,
}: {
  value: number;
  size?: "sm" | "md";
  className?: string;
}) {
  const filled = Math.round(value);
  return (
    <span
      role="img"
      aria-label={`${value} out of 5 stars`}
      className={cn("inline-flex items-center gap-0.5", className)}
    >
      {[1, 2, 3, 4, 5].map((star) => (
        <Star
          key={star}
          aria-hidden
          className={cn(
            size === "sm" ? "h-3.5 w-3.5" : "h-4 w-4",
            star <= filled
              ? "fill-[var(--secondary)] text-[var(--secondary)]"
              : "text-[var(--muted-foreground)] opacity-40",
          )}
        />
      ))}
    </span>
  );
}

/** Interactive 1–5 star picker used by the review form. */
export function StarRatingInput({
  value,
  onChange,
  disabled,
}: {
  value: number;
  onChange: (value: number) => void;
  disabled?: boolean;
}) {
  const [hovered, setHovered] = useState(0);
  const shown = hovered || value;

  return (
    <div
      role="radiogroup"
      aria-label="Rating"
      className="flex items-center gap-1"
      onMouseLeave={() => setHovered(0)}
    >
      {[1, 2, 3, 4, 5].map((star) => (
        <button
          key={star}
          type="button"
          role="radio"
          aria-checked={value === star}
          aria-label={`${star} star${star > 1 ? "s" : ""}`}
          disabled={disabled}
          onClick={() => onChange(star)}
          onMouseEnter={() => setHovered(star)}
          className="transition-transform hover:scale-110 disabled:opacity-50"
        >
          <Star
            aria-hidden
            className={cn(
              "h-5 w-5",
              star <= shown
                ? "fill-[var(--secondary)] text-[var(--secondary)]"
                : "text-[var(--muted-foreground)]",
            )}
          />
        </button>
      ))}
    </div>
  );
}
