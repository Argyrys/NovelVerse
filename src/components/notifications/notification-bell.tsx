"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bell, CheckCheck } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/cn";

type Item = {
  id: string;
  title: string;
  body: string | null;
  href: string | null;
  readAt: string | null;
  createdAt: string;
};

/**
 * Header notification bell. Fetches its own feed (unread badge + latest few)
 * so the header stays a static server render; opening the panel refreshes it.
 */
export function NotificationBell() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Item[]>([]);
  const [unread, setUnread] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);

  async function load() {
    try {
      const response = await fetch("/api/notifications?pageSize=8");
      const payload = await response.json().catch(() => null);
      if (response.ok && payload?.success) {
        setItems(payload.data.items);
        setUnread(payload.data.unreadCount);
      }
    } catch {
      /* transient — the badge simply stays as-is */
    }
  }

  useEffect(() => {
    let cancelled = false;
    fetch("/api/notifications?pageSize=8")
      .then((response) => response.json().catch(() => null))
      .then((payload) => {
        if (!cancelled && payload?.success) {
          setItems(payload.data.items);
          setUnread(payload.data.unreadCount);
        }
      })
      .catch(() => {
        /* transient — the badge simply stays as-is */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [open]);

  async function openItem(item: Item) {
    setOpen(false);
    if (!item.readAt) {
      try {
        await fetch(`/api/notifications/${item.id}`, {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ read: true }),
        });
        setUnread((value) => Math.max(0, value - 1));
      } catch {
        /* navigation still works */
      }
    }
    router.push(item.href ?? "/notifications");
    router.refresh();
  }

  async function markAllRead() {
    try {
      const response = await fetch("/api/notifications/read-all", { method: "POST" });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.success) throw new Error();
      setUnread(0);
      setItems((list) => list.map((item) => ({ ...item, readAt: item.readAt ?? new Date().toISOString() })));
      toast.success("All notifications marked as read.");
      router.refresh();
    } catch {
      toast.error("Could not update notifications.");
    }
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => {
          setOpen((value) => !value);
          if (!open) void load();
        }}
        aria-label={unread > 0 ? `Notifications (${unread} unread)` : "Notifications"}
        aria-expanded={open}
        className="relative flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border)] text-[var(--muted-foreground)] transition-colors hover:border-[var(--primary)] hover:text-foreground"
      >
        <Bell className="h-4 w-4" aria-hidden />
        {unread > 0 ? (
          <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--secondary)] px-1 text-[10px] font-semibold text-black">
            {unread > 9 ? "9+" : unread}
          </span>
        ) : null}
      </button>

      {open ? (
        <div className="absolute right-0 top-11 z-50 w-80 animate-fade-in-up overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface)] shadow-xl shadow-black/40">
          <div className="flex items-center justify-between border-b border-[var(--border)] px-3 py-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
              Notifications
            </p>
            {unread > 0 ? (
              <button
                type="button"
                onClick={() => void markAllRead()}
                className="flex items-center gap-1 text-xs text-[var(--primary)] hover:underline"
              >
                <CheckCheck className="h-3.5 w-3.5" aria-hidden /> Mark all read
              </button>
            ) : null}
          </div>

          {items.length === 0 ? (
            <p className="px-3 py-6 text-center text-sm text-[var(--muted-foreground)]">
              Nothing yet. Report resolutions and moderation news land here.
            </p>
          ) : (
            <ul className="max-h-80 overflow-y-auto">
              {items.map((item) => (
                <li key={item.id} className="border-b border-[var(--border)] last:border-0">
                  <button
                    type="button"
                    onClick={() => void openItem(item)}
                    className={cn(
                      "block w-full px-3 py-2.5 text-left transition-colors hover:bg-[var(--background)]",
                      !item.readAt && "bg-[var(--primary)]/5",
                    )}
                  >
                    <p className={cn("truncate text-sm", item.readAt ? "text-[var(--muted-foreground)]" : "text-foreground")}>
                      {item.title}
                    </p>
                    {item.body ? (
                      <p className="mt-0.5 line-clamp-2 text-xs text-[var(--muted-foreground)]">{item.body}</p>
                    ) : null}
                    <p className="mt-1 text-[10px] uppercase tracking-wider text-[var(--muted-foreground)]">
                      {new Date(item.createdAt).toLocaleString()}
                    </p>
                  </button>
                </li>
              ))}
            </ul>
          )}

          <div className="border-t border-[var(--border)] px-3 py-2 text-center">
            <Link
              href="/notifications"
              onClick={() => setOpen(false)}
              className="text-xs font-medium text-[var(--primary)] hover:underline"
            >
              View all notifications
            </Link>
          </div>
        </div>
      ) : null}
    </div>
  );
}
