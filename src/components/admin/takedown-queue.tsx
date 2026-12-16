"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ExternalLink, Gavel, RotateCcw, ShieldCheck, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/cn";
import type { TakedownDTO } from "@/modules/admin/types";

const STATUS_STYLE: Record<string, string> = {
  RECEIVED: "bg-[var(--secondary)]/15 text-[var(--secondary)]",
  UNDER_REVIEW: "bg-[var(--primary)]/15 text-[var(--primary)]",
  ACTIONED: "bg-emerald-500/15 text-emerald-400",
  REJECTED: "bg-[var(--muted-foreground)]/15 text-[var(--muted-foreground)]",
  WITHDRAWN: "bg-rose-500/15 text-rose-400",
};

const ROLE_LABEL: Record<string, string> = {
  OWNER: "Rights owner",
  AGENT: "Agent",
  AUTHORIZED: "Authorized representative",
};

/**
 * Copyright takedown queue. Nothing is removed automatically: an agent
 * reviews the request, decides (uphold/reject with a note), and the whole
 * path lands in the audit log.
 */
export function TakedownQueue({ requests }: { requests: TakedownDTO[] }) {
  const router = useRouter();
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [noteFor, setNoteFor] = useState<string | null>(null);
  const [note, setNote] = useState("");

  if (requests.length === 0) {
    return (
      <p className="rounded-lg border border-dashed border-[var(--border)] p-6 text-sm text-[var(--muted-foreground)]">
        No takedown requests match this filter.
      </p>
    );
  }

  async function transition(request: TakedownDTO, action: "start" | "reopen" | "uphold" | "reject") {
    if ((action === "uphold" || action === "reject") && !note.trim()) {
      setNoteFor(request.id);
      return toast.error("Add a resolution note before deciding.");
    }
    setPendingId(request.id);
    try {
      const response = await fetch(`/api/admin/takedowns/${request.id}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action,
          note: note.trim() || undefined,
        }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.success) {
        throw new Error(payload?.error?.message ?? "Action failed.");
      }
      toast.success(
        action === "start"
          ? "Request moved to review."
          : action === "uphold"
            ? "Request upheld — the work is actioned."
            : action === "reject"
              ? "Request rejected."
              : "Request reopened.",
      );
      setNoteFor(null);
      setNote("");
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Action failed.");
    } finally {
      setPendingId(null);
    }
  }

  return (
    <ul className="space-y-3">
      {requests.map((request) => {
        const decided = request.status === "ACTIONED" || request.status === "REJECTED";
        const open = request.status === "RECEIVED" || request.status === "UNDER_REVIEW";
        return (
          <li key={request.id} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={cn("rounded px-2 py-0.5 text-xs font-semibold", STATUS_STYLE[request.status])}>
                    {request.status.replace("_", " ")}
                  </span>
                  <Badge variant="outline">{ROLE_LABEL[request.reporterRole ?? ""] ?? "Reporter"}</Badge>
                  <span className="text-xs text-[var(--muted-foreground)]">
                    {new Date(request.createdAt).toLocaleString()}
                  </span>
                </div>
                <p className="text-sm text-foreground">
                  <span className="font-medium">{request.reporterName}</span>{" "}
                  <span className="text-[var(--muted-foreground)]">· {request.reporterEmail}</span>
                </p>
                <p className="whitespace-pre-wrap rounded border border-[var(--border)] bg-[var(--background)] p-2 text-xs text-[var(--muted-foreground)]">
                  {request.reason}
                </p>
                <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--muted-foreground)]">
                  {request.novel ? (
                    <Link
                      href={`/novels/${request.novel.slug}`}
                      target="_blank"
                      className="flex items-center gap-1 text-[var(--primary)] hover:underline"
                    >
                      {request.novel.title} <ExternalLink className="h-3 w-3" aria-hidden />
                    </Link>
                  ) : null}
                  {request.sourceUrl ? (
                    <a
                      href={request.sourceUrl}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="flex items-center gap-1 hover:text-[var(--primary)]"
                    >
                      Source <ExternalLink className="h-3 w-3" aria-hidden />
                    </a>
                  ) : null}
                  {request.evidenceUrl ? (
                    <a
                      href={request.evidenceUrl}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="flex items-center gap-1 hover:text-[var(--primary)]"
                    >
                      Evidence <ExternalLink className="h-3 w-3" aria-hidden />
                    </a>
                  ) : null}
                  {request.handledBy ? <span>Handled by {request.handledBy.name}</span> : null}
                </div>
                {request.resolutionNotes ? (
                  <p className="text-xs text-emerald-400">Resolution: {request.resolutionNotes}</p>
                ) : null}
              </div>

              <div className="flex shrink-0 flex-wrap items-center gap-2">
                {request.status === "RECEIVED" ? (
                  <Button
                    size="sm"
                    onClick={() => void transition(request, "start")}
                    disabled={pendingId === request.id}
                  >
                    <ShieldCheck className="h-3.5 w-3.5" aria-hidden /> Start review
                  </Button>
                ) : null}
                {open ? (
                  <Button
                    size="sm"
                    onClick={() => {
                      setNoteFor(noteFor === request.id ? null : request.id);
                      setNote("");
                    }}
                    disabled={pendingId === request.id}
                  >
                    <Gavel className="h-3.5 w-3.5" aria-hidden /> Decide
                  </Button>
                ) : null}
                {decided ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void transition(request, "reopen")}
                    disabled={pendingId === request.id}
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden /> Reopen
                  </Button>
                ) : null}
              </div>
            </div>

            {noteFor === request.id ? (
              <div className="mt-3 space-y-2 rounded border border-[var(--border)] bg-[var(--background)] p-3 animate-fade-in-up">
                <p className="text-xs font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
                  Resolution note
                </p>
                <Textarea
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  placeholder="What did you verify? Upheld = the work is removed/actioned; rejected = no violation found."
                  className="min-h-16 text-sm"
                  maxLength={1000}
                />
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    onClick={() => void transition(request, "uphold")}
                    disabled={pendingId === request.id}
                  >
                    Uphold (actioned)
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void transition(request, "reject")}
                    disabled={pendingId === request.id}
                  >
                    <XCircle className="h-3.5 w-3.5" aria-hidden /> Reject
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setNoteFor(null)}>
                    Cancel
                  </Button>
                </div>
              </div>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
