"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  ExternalLink,
  EyeOff,
  RotateCcw,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserX,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/cn";
import type { ReportDTO } from "@/modules/moderation/types";

const STATUS_STYLE: Record<string, { label: string; className: string }> = {
  OPEN: { label: "Open", className: "bg-[var(--secondary)]/15 text-[var(--secondary)]" },
  REVIEWING: { label: "Reviewing", className: "bg-[var(--primary)]/15 text-[var(--primary)]" },
  RESOLVED: { label: "Resolved", className: "bg-emerald-500/15 text-emerald-400" },
  DISMISSED: { label: "Dismissed", className: "bg-[var(--muted-foreground)]/15 text-[var(--muted-foreground)]" },
};

const REASON_LABEL: Record<string, string> = {
  spam: "Spam",
  harassment: "Harassment",
  spoiler: "Spoiler",
  plagiarism: "Plagiarism",
  copyright: "Copyright",
  adult_content: "Adult content",
  other: "Other",
};

async function postJson(url: string, body: unknown) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload?.success) {
    throw new Error(payload?.error?.message ?? "Request failed.");
  }
  return payload.data;
}

/**
 * Moderation report queue: status transitions (start/resolve/dismiss/reopen)
 * plus direct content actions (hide/delete/restore) and user warnings.
 */
export function ReportQueue({ reports }: { reports: ReportDTO[] }) {
  const router = useRouter();

  if (reports.length === 0) {
    return (
      <p className="rounded-lg border border-dashed border-[var(--border)] p-6 text-sm text-[var(--muted-foreground)]">
        Nothing in the queue. Reports filed by readers will show up here.
      </p>
    );
  }

  return (
    <ul className="space-y-3">
      {reports.map((report) => (
        <ReportRow
          key={report.id}
          report={report}
          onChanged={() => router.refresh()}
        />
      ))}
    </ul>
  );
}

function ReportRow({ report, onChanged }: { report: ReportDTO; onChanged: () => void }) {
  const [pending, setPending] = useState(false);
  const [showResolution, setShowResolution] = useState<null | "resolve" | "dismiss">(null);
  const [showActions, setShowActions] = useState(false);
  const [resolution, setResolution] = useState("");
  const [warnReason, setWarnReason] = useState("");

  const status = STATUS_STYLE[report.status] ?? STATUS_STYLE.OPEN;
  const isOpen = report.status === "OPEN" || report.status === "REVIEWING";

  async function transition(action: "start" | "resolve" | "dismiss" | "reopen") {
    setPending(true);
    try {
      await postJson(`/api/moderation/reports/${report.id}`, {
        action,
        resolution: resolution.trim() || undefined,
      });
      toast.success(
        action === "start"
          ? "Report assigned to you."
          : action === "resolve"
            ? "Report resolved — the reporter was notified."
            : action === "dismiss"
              ? "Report dismissed."
              : "Report reopened.",
      );
      setShowResolution(null);
      setResolution("");
      onChanged();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Action failed.");
    } finally {
      setPending(false);
    }
  }

  async function contentAction(action: "HIDE" | "DELETE" | "RESTORE") {
    if (action === "DELETE" && !window.confirm("Remove this content permanently from public view?")) return;
    setPending(true);
    try {
      await postJson("/api/moderation/actions", {
        targetType: report.targetType,
        targetId: report.targetId,
        action,
        reason: `Report #${report.id.slice(0, 8)} (${REASON_LABEL[report.reason] ?? report.reason})`,
      });
      toast.success(`Content ${action === "HIDE" ? "hidden" : action === "DELETE" ? "removed" : "restored"}.`);
      onChanged();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Action failed.");
    } finally {
      setPending(false);
    }
  }

  async function userAction(action: "WARN" | "BAN" | "UNBAN") {
    const reason = warnReason.trim();
    if (!reason) return toast.error("Describe the reason shown to the user.");
    if (
      action === "BAN" &&
      !window.confirm("Ban this account? Their sessions are revoked immediately.")
    ) {
      return;
    }
    setPending(true);
    try {
      await postJson("/api/moderation/actions", {
        targetType: "USER",
        targetId: report.targetId,
        action,
        reason,
      });
      toast.success(
        action === "WARN"
          ? "Warning sent to the user."
          : action === "BAN"
            ? "Account suspended and signed out everywhere."
            : "Account reinstated.",
      );
      setWarnReason("");
      setShowActions(false);
      onChanged();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Action failed.");
    } finally {
      setPending(false);
    }
  }

  const contentTarget = report.targetType === "REVIEW" || report.targetType === "COMMENT";
  const canContentAct = contentTarget && report.target?.unavailable !== true;

  return (
    <li className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className={cn("rounded px-2 py-0.5 text-xs font-semibold", status.className)}>
              {status.label}
            </span>
            <Badge variant="outline">{REASON_LABEL[report.reason] ?? report.reason}</Badge>
            <Badge variant="muted">{report.targetType}</Badge>
            <span className="text-xs text-[var(--muted-foreground)]">
              {new Date(report.createdAt).toLocaleString()}
            </span>
          </div>
          {report.target ? (
            <p className="truncate text-sm text-foreground">
              {report.target.href ? (
                <Link href={report.target.href} className="hover:text-[var(--primary)]" target="_blank">
                  {report.target.label} <ExternalLink className="inline h-3 w-3" aria-hidden />
                </Link>
              ) : (
                report.target.label
              )}
            </p>
          ) : (
            <p className="text-sm text-[var(--muted-foreground)]">Target no longer exists.</p>
          )}
          <p className="text-xs text-[var(--muted-foreground)]">
            Reported by {report.reporter?.name ?? "unknown"}
            {report.assignedTo ? ` · assigned to ${report.assignedTo.name}` : ""}
          </p>
          {report.details ? (
            <p className="whitespace-pre-wrap rounded border border-[var(--border)] bg-[var(--background)] p-2 text-xs text-[var(--muted-foreground)]">
              {report.details}
            </p>
          ) : null}
          {report.resolution ? (
            <p className="text-xs text-emerald-400">Resolution: {report.resolution}</p>
          ) : null}
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {report.status === "OPEN" ? (
            <Button size="sm" onClick={() => void transition("start")} disabled={pending}>
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden /> Start review
            </Button>
          ) : null}
          {isOpen ? (
            <>
              <Button
                size="sm"
                onClick={() => setShowResolution(showResolution === "resolve" ? null : "resolve")}
                disabled={pending}
              >
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden /> Resolve
              </Button>
              <Button size="sm" variant="outline" onClick={() => setShowResolution(showResolution === "dismiss" ? null : "dismiss")} disabled={pending}>
                Dismiss
              </Button>
            </>
          ) : (
            <Button size="sm" variant="outline" onClick={() => void transition("reopen")} disabled={pending}>
              <RotateCcw className="h-3.5 w-3.5" aria-hidden /> Reopen
            </Button>
          )}
          {canContentAct || report.targetType === "USER" ? (
            <Button size="sm" variant="ghost" onClick={() => setShowActions((value) => !value)} disabled={pending}>
              Actions
            </Button>
          ) : null}
        </div>
      </div>

      {showResolution ? (
        <div className="mt-3 space-y-2 rounded border border-[var(--border)] bg-[var(--background)] p-3 animate-fade-in-up">
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
            {showResolution === "resolve" ? "Resolution note" : "Dismissal note"}
          </p>
          <Textarea
            value={resolution}
            onChange={(event) => setResolution(event.target.value)}
            placeholder="What did you find? The reporter sees this when resolved."
            className="min-h-16 text-sm"
            maxLength={1000}
          />
          <div className="flex gap-2">
            <Button size="sm" onClick={() => void transition(showResolution)} disabled={pending}>
              {pending ? "Working…" : showResolution === "resolve" ? "Confirm resolve" : "Confirm dismiss"}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setShowResolution(null)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : null}

      {showActions ? (
        <div className="mt-3 space-y-3 rounded border border-[var(--border)] bg-[var(--background)] p-3 animate-fade-in-up">
          {canContentAct ? (
            <div className="flex flex-wrap items-center gap-2">
              <p className="w-full text-xs font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
                Content actions
              </p>
              <Button size="sm" variant="outline" onClick={() => void contentAction("HIDE")} disabled={pending}>
                <EyeOff className="h-3.5 w-3.5" aria-hidden /> Hide
              </Button>
              <Button size="sm" variant="outline" onClick={() => void contentAction("DELETE")} disabled={pending}>
                <Trash2 className="h-3.5 w-3.5" aria-hidden /> Remove
              </Button>
              <Button size="sm" variant="ghost" onClick={() => void contentAction("RESTORE")} disabled={pending}>
                Restore
              </Button>
            </div>
          ) : null}
          {report.targetType === "USER" ? (
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
                User actions
              </p>
              <Textarea
                value={warnReason}
                onChange={(event) => setWarnReason(event.target.value)}
                placeholder="Reason shown to the user…"
                className="min-h-14 text-sm"
                maxLength={500}
              />
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={() => void userAction("WARN")} disabled={pending}>
                  <UserX className="h-3.5 w-3.5" aria-hidden /> Warn user
                </Button>
                <Button size="sm" variant="outline" onClick={() => void userAction("BAN")} disabled={pending}>
                  <Ban className="h-3.5 w-3.5" aria-hidden /> Ban account
                </Button>
                <Button size="sm" variant="ghost" onClick={() => void userAction("UNBAN")} disabled={pending}>
                  <UserCheck className="h-3.5 w-3.5" aria-hidden /> Unban
                </Button>
              </div>
            </div>
          ) : null}
          {report.targetType === "NOVEL" || report.targetType === "CHAPTER" ? (
            <p className="flex items-start gap-2 text-xs text-[var(--muted-foreground)]">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
              Copyright claims run through the takedown queue in the{" "}
              <Link href="/admin/takedowns" className="text-[var(--primary)] hover:underline">
                admin dashboard
              </Link>
              .
            </p>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}
