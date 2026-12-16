"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { ImageUploadField } from "@/components/ui/image-upload-field";

const STATUSES = ["DRAFT", "ONGOING", "COMPLETED", "HIATUS", "DROPPED"] as const;

/**
 * Create a novel via POST /api/novels. On success the router lands on the
 * novel's studio edit page.
 */
export function NovelCreateForm() {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [synopsis, setSynopsis] = useState("");
  const [altTitle, setAltTitle] = useState("");
  const [description, setDescription] = useState("");
  const [coverUrl, setCoverUrl] = useState("");
  const [language, setLanguage] = useState("en");
  const [isAdult, setIsAdult] = useState(false);
  const [status, setStatus] = useState<(typeof STATUSES)[number]>("DRAFT");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      const response = await fetch("/api/novels", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title,
          synopsis,
          altTitle: altTitle || undefined,
          description: description || undefined,
          coverUrl: coverUrl || undefined,
          language,
          isAdult,
          status,
        }),
      });
      const json = await response.json();
      if (!response.ok || !json?.success) {
        setError(json?.error?.message ?? "Could not create the novel.");
        return;
      }
      router.push(`/author/${json.data.id}/edit`);
    } catch {
      setError("Network error.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div>
        <label htmlFor="novel-create-title" className="mb-1 block text-xs font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
          Title
        </label>
        <input
          id="novel-create-title"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          required
          maxLength={200}
          className="h-10 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 text-sm text-foreground"
        />
      </div>
      <div>
        <label htmlFor="novel-create-synopsis" className="mb-1 block text-xs font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
          Synopsis
        </label>
        <textarea
          id="novel-create-synopsis"
          value={synopsis}
          onChange={(event) => setSynopsis(event.target.value)}
          required
          maxLength={2000}
          rows={3}
          className="w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm text-foreground"
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="novel-create-alt" className="mb-1 block text-xs font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
            Alt title
          </label>
          <input
            id="novel-create-alt"
            value={altTitle}
            onChange={(event) => setAltTitle(event.target.value)}
            maxLength={200}
            className="h-10 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 text-sm text-foreground"
          />
        </div>
        <div>
          <label htmlFor="novel-create-language" className="mb-1 block text-xs font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
            Language
          </label>
          <input
            id="novel-create-language"
            value={language}
            onChange={(event) => setLanguage(event.target.value)}
            maxLength={12}
            className="h-10 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 text-sm text-foreground"
          />
        </div>
      </div>
      <div>
        <label htmlFor="novel-create-description" className="mb-1 block text-xs font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
          Description
        </label>
        <textarea
          id="novel-create-description"
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          maxLength={5000}
          rows={3}
          className="w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm text-foreground"
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <ImageUploadField
          kind="cover"
          label="Cover image"
          value={coverUrl}
          onChange={setCoverUrl}
          hint="Upload an image (JPG/PNG/WebP, up to 5 MB) or paste a URL."
        />
        <div>
          <label htmlFor="novel-create-status" className="mb-1 block text-xs font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
            Status
          </label>
          <select
            id="novel-create-status"
            value={status}
            onChange={(event) => setStatus(event.target.value as (typeof STATUSES)[number])}
            className="h-10 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 text-sm text-foreground"
          >
            {STATUSES.map((value) => (
              <option key={value} value={value}>{value}</option>
            ))}
          </select>
        </div>
      </div>
      <label className="flex items-center gap-2 text-sm text-foreground">
        <input type="checkbox" checked={isAdult} onChange={(event) => setIsAdult(event.target.checked)} />
        Adult content
      </label>
      {error ? <p className="text-sm text-[var(--destructive)]">{error}</p> : null}
      <Button type="submit" disabled={pending}>
        {pending ? "Creating…" : "Create novel"}
      </Button>
    </form>
  );
}
