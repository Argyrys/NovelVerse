"use client";

import { useState } from "react";
import { Scale, Send } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

type NovelOption = { id: string; title: string };

/**
 * Public copyright takedown intake. Posts to `/api/takedowns` (rate limited,
 * audited); on success shows the reference number the reporter can quote in
 * follow-ups. Nothing is auto-removed — an agent reviews every request.
 */
export function TakedownForm({ novels }: { novels: NovelOption[] }) {
  const [pending, setPending] = useState(false);
  const [reference, setReference] = useState<string | null>(null);
  const [form, setForm] = useState({
    reporterName: "",
    reporterEmail: "",
    reporterRole: "",
    novelId: "",
    sourceUrl: "",
    evidenceUrl: "",
    reason: "",
  });

  function update(key: keyof typeof form, value: string) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!form.reporterName.trim() || !form.reporterEmail.trim() || form.reason.trim().length < 20) {
      return toast.error("Fill in your name, email and a description of at least 20 characters.");
    }
    if (!form.novelId && !form.sourceUrl.trim()) {
      return toast.error("Point us at the work: pick a novel here, or paste a source URL.");
    }

    setPending(true);
    try {
      const response = await fetch("/api/takedowns", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          reporterName: form.reporterName.trim(),
          reporterEmail: form.reporterEmail.trim(),
          reporterRole: form.reporterRole || undefined,
          novelId: form.novelId || undefined,
          sourceUrl: form.sourceUrl.trim() || undefined,
          evidenceUrl: form.evidenceUrl.trim() || undefined,
          reason: form.reason.trim(),
        }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.success) {
        throw new Error(payload?.error?.message ?? "Submission failed.");
      }
      setReference(payload.data.id);
      toast.success("Takedown request filed.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Submission failed.");
    } finally {
      setPending(false);
    }
  }

  if (reference) {
    return (
      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-6 text-center">
        <Scale className="mx-auto h-8 w-8 text-emerald-400" aria-hidden />
        <h2 className="mt-3 font-display text-xl font-semibold text-foreground">Request received</h2>
        <p className="mx-auto mt-2 max-w-md text-sm text-[var(--muted-foreground)]">
          Your reference is <span className="font-mono text-foreground">{reference}</span>. An agent will
          review the request and contact you at the email provided. Nothing is removed automatically.
        </p>
        <Button
          variant="outline"
          size="sm"
          className="mt-4"
          onClick={() => {
            setReference(null);
            setForm({
              reporterName: "",
              reporterEmail: "",
              reporterRole: "",
              novelId: "",
              sourceUrl: "",
              evidenceUrl: "",
              reason: "",
            });
          }}
        >
          File another request
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-4 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="reporterName">Your name</Label>
          <Input
            id="reporterName"
            value={form.reporterName}
            onChange={(event) => update("reporterName", event.target.value)}
            maxLength={120}
            required
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="reporterEmail">Contact email</Label>
          <Input
            id="reporterEmail"
            type="email"
            value={form.reporterEmail}
            onChange={(event) => update("reporterEmail", event.target.value)}
            maxLength={200}
            required
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="reporterRole">Relationship to the work</Label>
          <select
            id="reporterRole"
            value={form.reporterRole}
            onChange={(event) => update("reporterRole", event.target.value)}
            className="h-9 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-2 text-sm text-foreground"
          >
            <option value="">Select…</option>
            <option value="OWNER">Rights owner</option>
            <option value="AGENT">Agent</option>
            <option value="AUTHORIZED">Authorized representative</option>
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="novelId">Novel on NovelVerse (optional)</Label>
          <select
            id="novelId"
            value={form.novelId}
            onChange={(event) => update("novelId", event.target.value)}
            className="h-9 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-2 text-sm text-foreground"
          >
            <option value="">Not listed / external source</option>
            {novels.map((novel) => (
              <option key={novel.id} value={novel.id}>
                {novel.title}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="sourceUrl">Source / original URL</Label>
          <Input
            id="sourceUrl"
            type="url"
            value={form.sourceUrl}
            onChange={(event) => update("sourceUrl", event.target.value)}
            placeholder="https://…"
            maxLength={500}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="evidenceUrl">Evidence URL (optional)</Label>
          <Input
            id="evidenceUrl"
            type="url"
            value={form.evidenceUrl}
            onChange={(event) => update("evidenceUrl", event.target.value)}
            placeholder="https://…"
            maxLength={500}
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="reason">Why is this a violation?</Label>
        <Textarea
          id="reason"
          value={form.reason}
          onChange={(event) => update("reason", event.target.value)}
          placeholder="Describe the copyrighted work, where it appears here, and your authority to act. At least 20 characters."
          className="min-h-28 text-sm"
          minLength={20}
          maxLength={4000}
          required
        />
        <p className="text-xs text-[var(--muted-foreground)]">
          We honor valid copyright requests and never bypass paywalls or republish paywalled chapters.
        </p>
      </div>

      <Button type="submit" disabled={pending}>
        <Send className="h-4 w-4" aria-hidden /> {pending ? "Submitting…" : "Submit takedown request"}
      </Button>    </form>
  );
}
