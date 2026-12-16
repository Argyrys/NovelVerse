"use client";

import { useEffect, useState } from "react";
import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

const STATUSES = ["DRAFT", "SCHEDULED", "PUBLISHED"] as const;

/**
 * Tiptap-based chapter body editor.
 * Loads the stored HTML, lets the author edit with starter-kit formatting,
 * and saves the HTML back via PATCH /api/novels/:id/chapters/:chapterId.
 */
export function ChapterEditor({
  novelId,
  chapterId,
  initialHtml,
  initialStatus,
}: {
  novelId: string;
  chapterId: string;
  initialHtml: string;
  initialStatus: string;
}) {
  const editor = useEditor({
    extensions: [StarterKit],
    content: initialHtml,
    immediatelyRender: false,
  });
  const [status, setStatus] = useState(initialStatus);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (editor) {
      editor.commands.setContent(initialHtml);
    }
  }, [editor, initialHtml]);

  if (!editor) {
    return (
      <div className="min-h-64 rounded-lg border border-[var(--border)] bg-[var(--surface)]" />
    );
  }

  async function handleSave() {
    setPending(true);
    try {
      const response = await fetch(`/api/novels/${novelId}/chapters/${chapterId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ content: editor?.getHTML() ?? "", status }),
      });
      const json = await response.json();
      if (!response.ok || !json?.success) {
        toast.error(json?.error?.message ?? "Could not save the chapter.");
        return;
      }
      toast.success("Chapter saved.");
    } catch {
      toast.error("Network error.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-xs font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
          Rich text
        </span>
        <div className="flex items-center gap-2">
          <select
            aria-label="Chapter status"
            value={status}
            onChange={(event) => setStatus(event.target.value)}
            className="h-9 rounded-md border border-[var(--border)] bg-[var(--background)] px-2 text-sm text-foreground"
          >
            {STATUSES.map((value) => (
              <option key={value} value={value}>{value}</option>
            ))}
          </select>
          <Button size="sm" onClick={handleSave} disabled={pending}>
            {pending ? "Saving…" : "Save"}
          </Button>
        </div>
      </div>
      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)]">
        <EditorContent editor={editor} />
      </div>
    </div>
  );
}
