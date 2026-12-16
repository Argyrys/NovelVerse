"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import type { ReviewDTO } from "@/modules/community/types";
import type { PaginationMeta } from "@/server/api/http";
import { ReviewForm } from "./review-form";
import { ReviewList } from "./review-list";

type Props = {
  novelId: string;
  initialItems: ReviewDTO[];
  initialMeta: PaginationMeta;
  viewerId: string | null;
  isLoggedIn: boolean;
  canReview: boolean;
  canModerate: boolean;
  /** The caller's existing review, if any. */
  existing: ReviewDTO | null;
};

/**
 * Reviews tab contents: write form + paginated list. Paging refetches from the
 * API so the viewer's own hidden rows and moderator view stay correct.
 */
export function ReviewSection({
  novelId,
  initialItems,
  initialMeta,
  viewerId,
  isLoggedIn,
  canReview,
  canModerate,
  existing,
}: Props) {
  const router = useRouter();
  const [items, setItems] = useState(initialItems);
  const [meta, setMeta] = useState(initialMeta);
  const [own, setOwn] = useState(existing);
  const [pageLoading, setPageLoading] = useState(false);

  async function goToPage(page: number) {
    setPageLoading(true);
    try {
      const response = await fetch(`/api/novels/${novelId}/reviews?page=${page}`);
      const payload = await response.json();
      if (response.ok && payload?.success) {
        setItems(payload.data.items as ReviewDTO[]);
        setMeta(payload.data.meta as PaginationMeta);
      }
    } finally {
      setPageLoading(false);
    }
  }

  /** After a write the aggregates change → refresh server-rendered numbers. */
  function refreshServer() {
    router.refresh();
  }

  return (
    <div className="space-y-4">
      {canReview ? (
        <ReviewForm
          novelId={novelId}
          existing={own}
          onChanged={(review) => {
            setOwn(review);
            setItems((current) => {
              const index = current.findIndex((item) => item.id === review.id);
              if (index === -1) return [review, ...current];
              const next = [...current];
              next[index] = review;
              return next;
            });
            refreshServer();
          }}
          onDeleted={() => {
            setOwn(null);
            refreshServer();
          }}
        />
      ) : isLoggedIn ? (
        <p className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 text-sm text-[var(--muted-foreground)]">
          You cannot review your own novel.
        </p>
      ) : (
        <p className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 text-sm text-[var(--muted-foreground)]">
          <Link href="/login" className="text-[var(--primary)] hover:underline">
            Sign in
          </Link>{" "}
          to rate and review this novel.
        </p>
      )}

      <ReviewList items={items} viewerId={viewerId} canModerate={canModerate} />

      {meta.totalPages > 1 ? (
        <div className="flex justify-center">
          <Button
            variant="outline"
            size="sm"
            disabled={pageLoading || !meta.hasNext}
            onClick={() => void goToPage(meta.page + 1)}
          >
            {pageLoading ? "Loading…" : `Older reviews (page ${meta.page + 1} of ${meta.totalPages})`}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
