"use client";

import { useState } from "react";
import { Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { StarDisplay, StarRatingInput } from "./star-rating";
import type { ReviewDTO } from "@/modules/community/types";

/** Write / edit the caller's own review (one per novel). */
export function ReviewForm({
  novelId,
  existing,
  onChanged,
  onDeleted,
}: {
  novelId: string;
  existing: ReviewDTO | null;
  onChanged: (review: ReviewDTO) => void;
  onDeleted: () => void;
}) {
  const [rating, setRating] = useState(existing?.rating ?? 0);
  const [title, setTitle] = useState(existing?.title ?? "");
  const [body, setBody] = useState(existing?.body ?? "");
  const [pending, setPending] = useState(false);
  const [editing, setEditing] = useState(!existing);

  async function submit() {
    if (rating < 1) return toast.error("Pick a star rating first.");
    setPending(true);
    try {
      const response = await fetch(`/api/novels/${novelId}/reviews`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ rating, title: title.trim() || undefined, body: body.trim() || undefined }),
      });
      const payload = await response.json();
      if (!response.ok || !payload?.success) {
        toast.error(payload?.error?.message ?? "Could not save your review.");
        return;
      }
      onChanged(payload.data as ReviewDTO);
      setEditing(false);
      toast.success(existing ? "Review updated." : "Review posted — thank you!");
    } catch {
      toast.error("Network error.");
    } finally {
      setPending(false);
    }
  }

  async function remove() {
    if (!window.confirm("Delete your review of this novel?")) return;
    setPending(true);
    try {
      const response = await fetch(`/api/novels/${novelId}/reviews`, { method: "DELETE" });
      if (!response.ok) {
        const payload = await response.json().catch(() => null);
        toast.error(payload?.error?.message ?? "Could not delete your review.");
        return;
      }
      onDeleted();
      toast.success("Review deleted.");
    } catch {
      toast.error("Network error.");
    } finally {
      setPending(false);
    }
  }

  if (existing && !editing) {
    return (
      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-medium text-foreground">Your review</p>
          <div className="flex items-center gap-1">
            <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
              <Pencil className="h-3.5 w-3.5" aria-hidden /> Edit
            </Button>
            <Button size="sm" variant="ghost" onClick={() => void remove()} disabled={pending}>
              <Trash2 className="h-3.5 w-3.5" aria-hidden /> Delete
            </Button>
          </div>
        </div>
        <div className="mt-1 flex items-center gap-2">
          <StarDisplay value={existing.rating} size="md" />
          <span className="text-sm text-[var(--muted-foreground)]">{existing.rating}.0</span>
        </div>
        {existing.title ? <p className="mt-2 text-sm font-medium">{existing.title}</p> : null}
        {existing.body ? <p className="mt-1 text-sm leading-relaxed text-[var(--muted-foreground)]">{existing.body}</p> : null}
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4">
      <p className="text-sm font-medium text-foreground">
        {existing ? "Edit your review" : "Rate this novel"}
      </p>
      <div className="mt-2">
        <StarRatingInput value={rating} onChange={setRating} disabled={pending} />
      </div>
      <div className="mt-3">
        <Input
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="Headline (optional)"
          maxLength={120}
          disabled={pending}
        />
      </div>
      <div className="mt-2">
        <Textarea
          value={body}
          onChange={(event) => setBody(event.target.value)}
          placeholder="What worked, what didn't, who would you recommend it to?"
          className="min-h-24"
          maxLength={5000}
          disabled={pending}
        />
      </div>
      <div className="mt-3 flex items-center gap-2">
        <Button size="sm" onClick={() => void submit()} disabled={pending}>
          {pending ? "Saving…" : existing ? "Update review" : "Post review"}
        </Button>
        {existing ? (
          <Button size="sm" variant="ghost" onClick={() => setEditing(false)} disabled={pending}>
            Cancel
          </Button>
        ) : null}
      </div>
    </div>
  );
}
