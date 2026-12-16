"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import { ImageUploadField } from "@/components/ui/image-upload-field";
import { Button } from "@/components/ui/button";

export function AvatarUpload({
  initialUrl,
  name,
}: {
  initialUrl: string | null;
  name: string;
}) {
  const router = useRouter();
  const [url, setUrl] = useState(initialUrl ?? "");
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setPending(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch("/api/me/profile", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ avatarUrl: url.trim() || null }),
      });
      const json = await res.json();
      if (!res.ok || !json?.success) {
        setError(json?.error?.message ?? "Could not save avatar.");
        return;
      }
      setMessage("Avatar updated.");
      router.refresh();
    } catch {
      setError("Network error.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-4">
        <Avatar className="size-14 border border-[var(--border)]">
          {url ? <AvatarImage src={url} alt="" /> : null}
          <AvatarFallback>{(name || "?").slice(0, 1).toUpperCase()}</AvatarFallback>
        </Avatar>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-foreground">Profile picture</p>
          <p className="text-xs text-[var(--muted-foreground)]">Shown on your author profile and comments.</p>
        </div>
      </div>
      <ImageUploadField
        kind="avatar"
        label="Avatar"
        value={url}
        onChange={setUrl}
        hint="Upload an image (JPG/PNG/WebP, up to 2 MB) or paste a URL."
      />
      <div className="flex items-center gap-3">
        <Button type="button" size="sm" onClick={() => void save()} disabled={pending}>
          {pending ? "Saving…" : "Save avatar"}
        </Button>
        {message ? <span className="text-xs text-emerald-400">{message}</span> : null}
        {error ? <span className="text-xs text-[var(--destructive)]">{error}</span> : null}
      </div>
    </div>
  );
}
