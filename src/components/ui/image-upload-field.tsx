"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";

type UploadKind = "avatar" | "cover";

type Props = {
  kind: UploadKind;
  label: string;
  value: string;
  onChange: (url: string) => void;
  placeholder?: string;
  hint?: string;
};

/**
 * Image URL field with an optional file upload.
 *
 * Upload flow: ask the server for a presigned/proxy target
 * (`POST /api/uploads/presign`), then PUT the file. If storage is not
 * configured the server returns 503 and we surface a clear message — the
 * manual URL input remains usable either way.
 */
export function ImageUploadField({ kind, label, value, onChange, placeholder, hint }: Props) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleFile(file: File) {
    setBusy(true);
    setError(null);
    try {
      const presignRes = await fetch("/api/uploads/presign", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ kind, contentType: file.type || "application/octet-stream", size: file.size }),
      });
      const presignJson = await presignRes.json();
      if (!presignRes.ok || !presignJson?.success) {
        setError(presignJson?.error?.message ?? "Upload is not available right now.");
        return;
      }

      const target = presignJson.data as {
        uploadUrl: string;
        publicUrl: string;
        method: "PUT";
        headers?: Record<string, string>;
      };

      const uploadRes = await fetch(target.uploadUrl, {
        method: target.method ?? "PUT",
        headers: target.headers ?? { "Content-Type": file.type },
        body: file,
      });

      if (!uploadRes.ok) {
        // The proxy returns JSON errors; presigned S3 returns XML/text.
        let message = "Upload failed.";
        try {
          const errJson = await uploadRes.json();
          message = errJson?.error?.message ?? message;
        } catch {
          /* non-JSON response (e.g. S3 error XML) */
        }
        setError(message);
        return;
      }

      // Proxy returns {success,data:{publicUrl}}; a direct S3 PUT returns 200/204 with no body.
      if (target.uploadUrl.startsWith("/api/uploads/proxy")) {
        try {
          const done = await uploadRes.json();
          onChange(done?.data?.publicUrl ?? target.publicUrl);
        } catch {
          onChange(target.publicUrl);
        }
      } else {
        onChange(target.publicUrl);
      }
    } catch {
      setError("Upload failed. Check your connection and try again.");
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  return (
    <div>
      <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
        {label}
      </label>
      <div className="flex gap-2">
        <input
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder ?? "https://…"}
          className="h-10 min-w-0 flex-1 rounded-md border border-[var(--border)] bg-[var(--background)] px-3 text-sm text-foreground"
        />
        <input
          ref={inputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/gif,image/avif"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void handleFile(file);
          }}
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={() => inputRef.current?.click()}
          className="shrink-0"
        >
          {busy ? "Uploading…" : "Upload"}
        </Button>
        {value ? (
          <Button type="button" variant="ghost" size="sm" onClick={() => onChange("")} className="shrink-0">
            Clear
          </Button>
        ) : null}
      </div>
      {hint ? <p className="mt-1 text-xs text-[var(--muted-foreground)]">{hint}</p> : null}
      {error ? <p className="mt-1 text-xs text-[var(--destructive)]">{error}</p> : null}
      {value ? (
        <div className="mt-2 flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={value} alt="" className="h-16 w-12 rounded-md border border-[var(--border)] object-cover" />
          <span className="min-w-0 truncate text-xs text-[var(--muted-foreground)]">{value}</span>
        </div>
      ) : null}
    </div>
  );
}
