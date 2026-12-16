"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckCheck, MailOpen } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import type { NotificationDTO } from "@/modules/notifications/types";

const TYPE_LABEL: Record<string, string> = {
  SYSTEM: "System",
  REPORT_RESOLVED: "Report",
  REVIEW_REPLY: "Review",
  TRANSLATION_READY: "Translation",
  CHAPTER_PUBLISHED: "Chapter",
  NOVEL_UPDATED: "Novel",
  AUTHOR_UPDATE: "Author",
};

/**
 * Notification feed rows with per-item and bulk mark-as-read. Mutations are
 * optimistic, then `router.refresh()` re-syncs the server-rendered list.
 */
export function NotificationList({ items }: { items: NotificationDTO[] }) {
  const router = useRouter();
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function setRead(id: string, read: boolean) {
    setPendingId(id);
    try {
      const response = await fetch(`/api/notifications/${id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ read }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.success) throw new Error(payload?.error?.message);
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update notification.");
    } finally {
      setPendingId(null);
    }
  }

  async function markAllRead() {
    setBusy(true);
    try {
      const response = await fetch("/api/notifications/read-all", { method: "POST" });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.success) throw new Error();
      toast.success("All notifications marked as read.");
      router.refresh();
    } catch {
      toast.error("Could not update notifications.");
    } finally {
      setBusy(false);
    }
  }

  if (items.length === 0) {
    return (
      <p className="rounded-lg border border-dashed border-[var(--border)] p-6 text-sm text-[var(--muted-foreground)]">
        No notifications yet — report resolutions, moderation notices and publish events show up here.
      </p>
    );
  }

  const hasUnread = items.some((item) => !item.readAt);

  return (
    <div className="space-y-3">
      {hasUnread ? (
        <div className="flex justify-end">
          <Button size="sm" variant="outline" onClick={() => void markAllRead()} disabled={busy}>
            <CheckCheck className="h-3.5 w-3.5" aria-hidden /> {busy ? "Updating…" : "Mark all as read"}
          </Button>
        </div>
      ) : null}

      <ul className="space-y-2">
        {items.map((item) => (
          <li
            key={item.id}
            className={cn(
              "flex flex-wrap items-start justify-between gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4",
              !item.readAt && "border-l-2 border-l-[var(--primary)]",
            )}
          >
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="muted">{TYPE_LABEL[item.type] ?? item.type}</Badge>
                {!item.readAt ? (
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--primary)]">
                    Unread
                  </span>
                ) : null}
              </div>
              <p className={cn("text-sm", item.readAt ? "text-[var(--muted-foreground)]" : "text-foreground")}>
                {item.title}
              </p>
              {item.body ? (
                <p className="whitespace-pre-wrap text-sm text-[var(--muted-foreground)]">{item.body}</p>
              ) : null}
              <p className="text-xs text-[var(--muted-foreground)]">
                {new Date(item.createdAt).toLocaleString()}
              </p>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {item.href ? (
                <Button asChild size="sm" variant="ghost">
                  <Link href={item.href}>Open</Link>
                </Button>
              ) : null}
              <Button
                size="sm"
                variant="outline"
                onClick={() => void setRead(item.id, !item.readAt)}
                disabled={pendingId === item.id}
              >
                <MailOpen className="h-3.5 w-3.5" aria-hidden />
                {item.readAt ? "Mark unread" : "Mark read"}
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
