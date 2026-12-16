"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

/** Two-step delete for a translation project (refused while published). */
export function TranslationDelete({ translationId }: { translationId: string }) {
  const router = useRouter();
  const [armed, setArmed] = useState(false);
  const [pending, setPending] = useState(false);

  async function handleDelete() {
    setPending(true);
    try {
      const response = await fetch(`/api/translations/${translationId}`, { method: "DELETE" });
      const payload = await response.json();
      if (!response.ok || !payload?.success) {
        toast.error(payload?.error?.message ?? "Could not delete the translation.");
        setArmed(false);
        return;
      }
      toast.success("Translation deleted.");
      router.push("/translate");
      router.refresh();
    } catch {
      toast.error("Network error.");
    } finally {
      setPending(false);
    }
  }

  if (!armed) {
    return (
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => setArmed(true)}
        className="text-[var(--destructive)] hover:border-[var(--destructive)]"
      >
        <Trash2 className="h-3.5 w-3.5" aria-hidden /> Delete
      </Button>
    );
  }

  return (
    <div className="flex items-center gap-2">
      <Button
        type="button"
        variant="destructive"
        size="sm"
        onClick={() => void handleDelete()}
        disabled={pending}
      >
        {pending ? "Deleting…" : "Delete forever?"}
      </Button>
      <Button type="button" variant="ghost" size="sm" onClick={() => setArmed(false)}>
        Keep
      </Button>
    </div>
  );
}
