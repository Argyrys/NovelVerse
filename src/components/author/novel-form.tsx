"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ImageUploadField } from "@/components/ui/image-upload-field";
import type { NovelStatus, NovelOrigin, NovelVisibility } from "@prisma/client";

const STATUSES: NovelStatus[] = ["DRAFT", "ONGOING", "COMPLETED", "HIATUS", "DROPPED"];
const ORIGINS: NovelOrigin[] = ["ORIGINAL", "LICENSED", "EXTERNAL_REFERENCE", "AUTHORIZED_IMPORT"];
const VISIBILITIES: NovelVisibility[] = ["PUBLIC", "UNLISTED", "PRIVATE"];

export type NovelFormValues = {
  title: string;
  synopsis: string;
  altTitle: string;
  description: string;
  coverUrl: string;
  language: string;
  isAdult: boolean;
  origin: NovelOrigin;
  status: NovelStatus;
  visibility: NovelVisibility;
};

/**
 * Edit a novel's metadata via PATCH /api/novels/:id.
 * The status select drives the publishing workflow (DRAFT → ONGOING → COMPLETED).
 */
export function NovelForm({
  novelId,
  initial,
}: {
  novelId: string;
  initial: NovelFormValues;
}) {
  const router = useRouter();
  const [values, setValues] = useState<NovelFormValues>(initial);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function update<K extends keyof NovelFormValues>(key: K, value: NovelFormValues[K]) {
    setValues((current) => ({ ...current, [key]: value }));
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      const response = await fetch(`/api/novels/${novelId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(values),
      });
      const json = await response.json();
      if (!response.ok || !json?.success) {
        setError(json?.error?.message ?? "Could not save the novel.");
        return;
      }
      toast.success("Novel saved.");
      router.refresh();
    } catch {
      setError("Network error.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div>
        <label htmlFor="novel-edit-title" className="mb-1 block text-xs font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
          Title
        </label>
        <input
          id="novel-edit-title"
          value={values.title}
          onChange={(event) => update("title", event.target.value)}
          required
          maxLength={200}
          className="h-10 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 text-sm text-foreground"
        />
      </div>
      <div>
        <label htmlFor="novel-edit-synopsis" className="mb-1 block text-xs font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
          Synopsis
        </label>
        <textarea
          id="novel-edit-synopsis"
          value={values.synopsis}
          onChange={(event) => update("synopsis", event.target.value)}
          required
          maxLength={2000}
          rows={3}
          className="w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm text-foreground"
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="novel-edit-alt" className="mb-1 block text-xs font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
            Alt title
          </label>
          <input
            id="novel-edit-alt"
            value={values.altTitle}
            onChange={(event) => update("altTitle", event.target.value)}
            maxLength={200}
            className="h-10 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 text-sm text-foreground"
          />
        </div>
        <div>
          <label htmlFor="novel-edit-language" className="mb-1 block text-xs font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
            Language
          </label>
          <input
            id="novel-edit-language"
            value={values.language}
            onChange={(event) => update("language", event.target.value)}
            maxLength={12}
            className="h-10 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 text-sm text-foreground"
          />
        </div>
      </div>
      <ImageUploadField
        kind="cover"
        label="Cover image"
        value={values.coverUrl}
        onChange={(url) => update("coverUrl", url)}
        hint="Upload an image (JPG/PNG/WebP, up to 5 MB) or paste a URL."
      />
      <div>
        <label htmlFor="novel-edit-description" className="mb-1 block text-xs font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
          Description
        </label>
        <textarea
          id="novel-edit-description"
          value={values.description}
          onChange={(event) => update("description", event.target.value)}
          maxLength={5000}
          rows={3}
          className="w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm text-foreground"
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="novel-edit-origin" className="mb-1 block text-xs font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
            Origin
          </label>
          <select
            id="novel-edit-origin"
            value={values.origin}
            onChange={(event) => update("origin", event.target.value as NovelOrigin)}
            className="h-10 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 text-sm text-foreground"
          >
            {ORIGINS.map((value) => (
              <option key={value} value={value}>{value}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="novel-edit-visibility" className="mb-1 block text-xs font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
            Visibility
          </label>
          <select
            id="novel-edit-visibility"
            value={values.visibility}
            onChange={(event) => update("visibility", event.target.value as NovelVisibility)}
            className="h-10 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 text-sm text-foreground"
          >
            {VISIBILITIES.map((value) => (
              <option key={value} value={value}>{value}</option>
            ))}
          </select>
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="novel-edit-status" className="mb-1 block text-xs font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
            Status
          </label>
          <select
            id="novel-edit-status"
            value={values.status}
            onChange={(event) => update("status", event.target.value as NovelStatus)}
            className="h-10 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 text-sm text-foreground"
          >
            {STATUSES.map((value) => (
              <option key={value} value={value}>{value}</option>
            ))}
          </select>
        </div>
        <div className="flex items-end">
          <label className="flex items-center gap-2 text-sm text-foreground">
            <input
              type="checkbox"
              checked={values.isAdult}
              onChange={(event) => update("isAdult", event.target.checked)}
            />
            Adult content
          </label>
        </div>
      </div>
      {error ? <p className="text-sm text-[var(--destructive)]">{error}</p> : null}
      <Button type="submit" disabled={pending}>
        {pending ? "Saving…" : "Save novel"}
      </Button>
    </form>
  );
}
