"use client";

import { useState } from "react";
import { Flag, Send, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

/** Reason choices mirrored from `reportCreateSchema` (the API validates them). */
const REASONS: Array<{ value: string; label: string }> = [
  { value: "spam", label: "Spam or scam" },
  { value: "harassment", label: "Harassment or abuse" },
  { value: "spoiler", label: "Spoilers outside spoiler tags" },
  { value: "plagiarism", label: "Plagiarism" },
  { value: "copyright", label: "Copyright infringement" },
  { value: "adult_content", label: "Adult content in the wrong place" },
  { value: "other", label: "Something else" },
];

/**
 * Inline "flag for moderation" control. Opens a compact reason form; after a
 * successful report it collapses to a static "Reported" marker (the queue
 * deduplicates repeat reports server-side).
 */
export function ReportButton({
  targetType,
  targetId,
  className,
}: {
  targetType: string;
  targetId: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [details, setDetails] = useState("");
  const [pending, setPending] = useState(false);
  const [reported, setReported] = useState(false);

  async function submit() {
    if (!reason) return toast.error("Choose a reason.");
    setPending(true);
    try {
      const response = await fetch("/api/reports", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ targetType, targetId, reason, details: details.trim() || undefined }),
      });
      const payload = await response.json();
      if (response.status === 409) {
        setReported(true);
        setOpen(false);
        toast.info("You already have an open report for this content.");
        return;
      }
      if (!response.ok || !payload?.success) {
        toast.error(payload?.error?.message ?? "Could not send the report.");
        return;
      }
      setReported(true);
      setOpen(false);
      toast.success("Report sent to the moderation team.");
    } catch {
      toast.error("Network error.");
    } finally {
      setPending(false);
    }
  }

  if (reported) {
    return (
      <span className={className ?? "text-xs text-[var(--muted-foreground)]"}>Reported</span>
    );
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={className}
        aria-label="Report this content"
        title="Report"
      >
        <Flag className="h-3.5 w-3.5" aria-hidden />
      </button>
    );
  }

  return (
    <div className="w-full rounded-md border border-[var(--border)] bg-[var(--background)] p-3 animate-fade-in-up sm:w-80">
      <div className="flex items-center justify-between">
        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
          Report content
        </p>
        <button
          type="button"
          onClick={() => setOpen(false)}
          aria-label="Cancel report"
          className="text-[var(--muted-foreground)] hover:text-foreground"
        >
          <X className="h-3.5 w-3.5" aria-hidden />
        </button>
      </div>
      <div className="mt-2">
        <Label htmlFor={`report-reason-${targetId}`} className="text-xs">
          Reason
        </Label>
        <select
          id={`report-reason-${targetId}`}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          className="mt-1 h-9 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-2 text-sm text-foreground"
        >
          <option value="">Choose a reason…</option>
          {REASONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </div>
      <div className="mt-2">
        <Label htmlFor={`report-details-${targetId}`} className="text-xs">
          Details {reason === "other" ? "(required)" : "(optional)"}
        </Label>
        <Textarea
          id={`report-details-${targetId}`}
          value={details}
          onChange={(event) => setDetails(event.target.value)}
          placeholder="What should the moderators know?"
          className="mt-1 min-h-16 text-sm"
          maxLength={1000}
        />
      </div>
      <div className="mt-2 flex items-center gap-2">
        <Button size="sm" onClick={() => void submit()} disabled={pending}>
          <Send className="h-3.5 w-3.5" aria-hidden /> {pending ? "Sending…" : "Send report"}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
