"use client";

import { useState } from "react";
import { Plus, Save, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { GlossaryEntry } from "@/modules/translations/types";

/**
 * Project glossary: { source, target, note } terminology shared by everyone
 * working on the translation. Editable rows with a single batch save.
 */
export function GlossaryPanel({
  translationId,
  entries,
  editable,
}: {
  translationId: string;
  entries: GlossaryEntry[];
  editable: boolean;
}) {
  const [items, setItems] = useState<GlossaryEntry[]>(entries);
  const [dirty, setDirty] = useState(false);
  const [pending, setPending] = useState(false);

  function update(index: number, patch: Partial<GlossaryEntry>) {
    setItems((current) =>
      current.map((entry, position) => (position === index ? { ...entry, ...patch } : entry)),
    );
    setDirty(true);
  }

  function addEntry() {
    setItems((current) => [...current, { source: "", target: "" }]);
    setDirty(true);
  }

  function removeEntry(index: number) {
    setItems((current) => current.filter((_, position) => position !== index));
    setDirty(true);
  }

  async function save() {
    const entries = items
      .map((entry) => ({
        source: entry.source.trim(),
        target: entry.target.trim(),
        ...(entry.note?.trim() ? { note: entry.note.trim() } : {}),
      }))
      .filter((entry) => entry.source && entry.target);

    setPending(true);
    try {
      const response = await fetch(`/api/translations/${translationId}/glossary`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ entries }),
      });
      const payload = await response.json();
      if (!response.ok || !payload?.success) {
        toast.error(payload?.error?.message ?? "Could not save the glossary.");
        return;
      }
      setItems(payload.data.entries as GlossaryEntry[]);
      setDirty(false);
      toast.success("Glossary saved.");
    } catch {
      toast.error("Network error.");
    } finally {
      setPending(false);
    }
  }

  if (!editable && items.length === 0) {
    return (
      <p className="text-sm text-[var(--muted-foreground)]">No glossary entries yet.</p>
    );
  }

  if (!editable) {
    return (
      <ul className="space-y-2 text-sm">
        {items.map((entry, index) => (
          <li key={index} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="font-medium text-foreground">{entry.source}</span>
            <span className="text-[var(--muted-foreground)]">→</span>
            <span className="text-[var(--secondary)]">{entry.target}</span>
            {entry.note ? (
              <span className="w-full text-xs text-[var(--muted-foreground)]">{entry.note}</span>
            ) : null}
          </li>
        ))}
      </ul>
    );
  }

  return (
    <div className="space-y-3">
      {items.length === 0 ? (
        <p className="text-sm text-[var(--muted-foreground)]">
          No entries yet — add the terms that must stay consistent across chapters.
        </p>
      ) : (
        <ul className="space-y-2">
          {items.map((entry, index) => (
            <li key={index} className="flex items-start gap-2">
              <Input
                value={entry.source}
                onChange={(event) => update(index, { source: event.target.value })}
                placeholder="Source term"
                aria-label={`Glossary source term ${index + 1}`}
                className="h-9 flex-1"
              />
              <Input
                value={entry.target}
                onChange={(event) => update(index, { target: event.target.value })}
                placeholder="Translation"
                aria-label={`Glossary translation ${index + 1}`}
                className="h-9 flex-1"
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-9 w-9 shrink-0 text-[var(--muted-foreground)] hover:text-[var(--destructive)]"
                onClick={() => removeEntry(index)}
                aria-label={`Remove entry ${index + 1}`}
              >
                <Trash2 className="h-4 w-4" aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" size="sm" onClick={addEntry}>
          <Plus className="h-3.5 w-3.5" aria-hidden /> Add entry
        </Button>
        <Button type="button" size="sm" onClick={save} disabled={!dirty || pending}>
          <Save className="h-3.5 w-3.5" aria-hidden /> {pending ? "Saving…" : "Save glossary"}
        </Button>
        {dirty ? (
          <span className="text-xs text-[var(--secondary)]">Unsaved changes</span>
        ) : null}
      </div>
    </div>
  );
}
