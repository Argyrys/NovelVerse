"use client";

import { Star } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import type { ReviewDTO } from "@/modules/community/types";
import { ReportButton } from "./report-button";
import { StarDisplay } from "./star-rating";

function initials(name: string) {
  return name
    .split(/\s+/)
    .map((part) => part[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

const STATUS_BADGE: Record<string, { label: string; variant: "default" | "muted" | "destructive" | "outline" }> = {
  HIDDEN: { label: "Hidden by moderators", variant: "destructive" },
  REMOVED: { label: "Removed", variant: "destructive" },
};

/** Review list. Own reviews are flagged; hidden/removed rows show a badge. */
export function ReviewList({
  items,
  viewerId,
  canModerate,
}: {
  items: ReviewDTO[];
  viewerId: string | null;
  canModerate: boolean;
}) {
  if (items.length === 0) {
    return (
      <EmptyState
        icon={Star}
        title="No reviews yet"
        description="Be the first to share what you thought of this novel."
      />
    );
  }

  return (
    <ul className="space-y-3">
      {items.map((review) => {
        const badge = STATUS_BADGE[review.status];
        const hidden = review.status !== "VISIBLE";
        return (
          <li
            key={review.id}
            className={`rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 ${hidden ? "opacity-70" : ""}`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <Avatar className="h-8 w-8">
                  {review.user.image ? <AvatarImage src={review.user.image} alt="" /> : null}
                  <AvatarFallback>{initials(review.user.name)}</AvatarFallback>
                </Avatar>
                <div>
                  <p className="text-sm font-medium text-foreground">
                    {review.user.username ? `@${review.user.username}` : review.user.name}
                    {review.isOwn ? (
                      <Badge variant="outline" className="ml-2 align-middle">
                        You
                      </Badge>
                    ) : null}
                  </p>
                  <div className="mt-0.5 flex items-center gap-2">
                    <StarDisplay value={review.rating} />
                    <span className="text-xs text-[var(--muted-foreground)]">
                      {new Date(review.createdAt).toLocaleDateString()}
                    </span>
                  </div>
                </div>
              </div>
              {!review.isOwn && viewerId && !canModerate ? (
                <ReportButton
                  targetType="REVIEW"
                  targetId={review.id}
                  className="text-[var(--muted-foreground)] transition-colors hover:text-[var(--secondary)]"
                />
              ) : null}
            </div>
            {badge ? (
              <div className="mt-2">
                <Badge variant={badge.variant}>{badge.label}</Badge>
              </div>
            ) : null}
            {review.title ? (
              <p className="mt-3 text-sm font-semibold text-foreground">{review.title}</p>
            ) : null}
            {review.body ? (
              <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-[var(--muted-foreground)]">
                {review.body}
              </p>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
