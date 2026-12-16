"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

const CHAPTER_STATUSES = ["DRAFT", "SCHEDULED", "PUBLISHED"] as const;

/**
 * Create a chapter via POST /api/novels/:id/chapters.
 * The chapter number defaults to max(number) + 1.
 */
export function ChapterCreateForm({ novelId }: { novelId: string }) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [number, setNumber] = useState("");
  const [status, setStatus] = useState<(typeof CHAPTER_STATUSES)[number]>("DRAFT");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      const response = await fetch(`/api/novels/${novelId}/chapters`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title,
          number: number ? Number(number) : undefined,
          status,
        }),
      });
      const json = await response.json();
      if (!response.ok || !json?.success) {
        setError(json?.error?.message ?? "Could not create the chapter.");
        return;
      }
      setTitle("");
      setNumber("");
      setStatus("DRAFT");
      toast.success("Chapter created.");
      router.refresh();
    } catch {
      setError("Network error.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-wrap items-end gap-3">
      <div className="min-w-48 flex-1">
        <label htmlFor="chapter-create-title" className="mb-1 block text-xs font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
          Title
        </label>
        <input
          id="chapter-create-title"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          required
          maxLength={200}
          className="h-10 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 text-sm text-foreground"
        />
      </div>
      <div className="w-24">
        <label htmlFor="chapter-create-number" className="mb-1 block text-xs font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
          # (optional)
        </label>
        <input
          id="chapter-create-number"
          type="number"
          min={1}
          value={number}
          onChange={(event) => setNumber(event.target.value)}
          className="h-10 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 text-sm text-foreground"
        />
      </div>
      <div>
        <label htmlFor="chapter-create-status" className="mb-1 block text-xs font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
          Status
        </label>
        <select
          id="chapter-create-status"
          value={status}
          onChange={(event) => setStatus(event.target.value as (typeof CHAPTER_STATUSES)[number])}
          className="h-10 rounded-md border border-[var(--border)] bg-[var(--background)] px-3 text-sm text-foreground"
        >
          {CHAPTER_STATUSES.map((value) => (
            <option key={value} value={value}>{value}</option>
          ))}
        </select>
      </div>
      {error ? <p className="text-sm text-[var(--destructive)]">{error}</p> : null}
      <Button type="submit" disabled={pending}>
        {pending ? "Adding…" : "Add chapter"}
      </Button>
    </form>
  );
}
