"use client";

import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

/**
 * Delete a chapter via DELETE /api/novels/:id/chapters/:chapterId.
 */
export function ChapterDeleteButton({ novelId, chapterId }: { novelId: string; chapterId: string }) {
  const router = useRouter();

  async function handleDelete() {
    if (!window.confirm("Delete this chapter? This cannot be undone.")) return;
    try {
      const response = await fetch(`/api/novels/${novelId}/chapters/${chapterId}`, {
        method: "DELETE",
      });
      const json = await response.json();
      if (!response.ok || !json?.success) {
        toast.error(json?.error?.message ?? "Could not delete the chapter.");
        return;
      }
      router.refresh();
    } catch {
      toast.error("Network error.");
    }
  }

  return (
    <Button variant="ghost" size="sm" onClick={handleDelete}>
      Delete
    </Button>
  );
}
