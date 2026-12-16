"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

export type ProfileSettingsValues = {
  fontSize: number;
  fontFamily: "serif" | "sans" | "mono";
  lineHeight: number;
  readingWidth: number;
  theme: "dark" | "light" | "sepia";
};

/** Form for editing reader preferences via PATCH /api/me/settings. */
export function ProfileSettingsForm({
  initial,
  onSaved,
}: {
  initial: ProfileSettingsValues;
  onSaved?: () => void;
}) {
  const [values, setValues] = useState<ProfileSettingsValues>(initial);
  const [pending, setPending] = useState(false);

  function update<K extends keyof ProfileSettingsValues>(key: K, value: ProfileSettingsValues[K]) {
    setValues((current) => ({ ...current, [key]: value }));
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    try {
      const response = await fetch("/api/me/settings", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(values),
      });
      if (!response.ok) {
        toast.error("Could not save settings.");
        return;
      }
      toast.success("Settings saved.");
      onSaved?.();
    } catch {
      toast.error("Could not save settings.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="profile-font-size" className="mb-1 block text-xs font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
            Font size (px)
          </label>
          <input
            id="profile-font-size"
            type="number"
            min={12}
            max={32}
            value={values.fontSize}
            onChange={(event) => update("fontSize", Number(event.target.value))}
            className="h-10 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 text-sm text-foreground"
          />
        </div>
        <div>
          <label htmlFor="profile-reading-width" className="mb-1 block text-xs font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
            Reading width (px)
          </label>
          <input
            id="profile-reading-width"
            type="number"
            min={420}
            max={1100}
            step={20}
            value={values.readingWidth}
            onChange={(event) => update("readingWidth", Number(event.target.value))}
            className="h-10 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 text-sm text-foreground"
          />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <div>
          <label htmlFor="profile-font-family" className="mb-1 block text-xs font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
            Typeface
          </label>
          <select
            id="profile-font-family"
            value={values.fontFamily}
            onChange={(event) => update("fontFamily", event.target.value as ProfileSettingsValues["fontFamily"])}
            className="h-10 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 text-sm text-foreground"
          >
            <option value="serif">Serif</option>
            <option value="sans">Sans</option>
            <option value="mono">Mono</option>
          </select>
        </div>
        <div>
          <label htmlFor="profile-line-height" className="mb-1 block text-xs font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
            Line height
          </label>
          <input
            id="profile-line-height"
            type="number"
            min={1.2}
            max={2.4}
            step={0.05}
            value={values.lineHeight}
            onChange={(event) => update("lineHeight", Number(event.target.value))}
            className="h-10 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 text-sm text-foreground"
          />
        </div>
        <div>
          <label htmlFor="profile-theme" className="mb-1 block text-xs font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
            Theme
          </label>
          <select
            id="profile-theme"
            value={values.theme}
            onChange={(event) => update("theme", event.target.value as ProfileSettingsValues["theme"])}
            className="h-10 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 text-sm text-foreground"
          >
            <option value="dark">Dark</option>
            <option value="light">Light</option>
            <option value="sepia">Sepia</option>
          </select>
        </div>
      </div>

      <Button type="submit" disabled={pending}>Save settings</Button>
    </form>
  );
}
