"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Bookmark } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";

/**
 * Bookmark toggle. Requires an authenticated session; guests are redirected
 * to the sign-in page instead of receiving a dead button.
 */
export function BookmarkButton({
  novelId,
  initialBookmarked,
  className,
}: {
  novelId: string;
  initialBookmarked: boolean;
  className?: string;
}) {
  const router = useRouter();
  const [bookmarked, setBookmarked] = useState(initialBookmarked);
  const [pending, startTransition] = useTransition();

  function toggle() {
    startTransition(async () => {
      try {
        const response = await fetch(`/api/novels/${novelId}/bookmark`, {
          method: bookmarked ? "DELETE" : "POST",
        });
        const payload = await response.json();

        if (response.status === 401) {
          toast.info("Sign in to bookmark novels.");
          router.push("/login");
          return;
        }
        if (!response.ok) {
          throw new Error(payload?.error?.message ?? "Request failed");
        }

        setBookmarked(!bookmarked);
        toast.success(bookmarked ? "Removed from bookmarks." : "Added to bookmarks.");
        router.refresh();
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Could not update bookmark.");
      }
    });
  }

  return (
    <Button
      type="button"
      variant={bookmarked ? "secondary" : "outline"}
      onClick={toggle}
      disabled={pending}
      aria-pressed={bookmarked}
      className={cn(className)}
    >
      <Bookmark
        className={cn("h-4 w-4", bookmarked && "fill-[var(--primary)] text-[var(--primary)]")}
        aria-hidden
      />
      {bookmarked ? "Bookmarked" : "Bookmark"}
    </Button>
  );
}
