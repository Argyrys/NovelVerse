import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Bell } from "lucide-react";
import { getCurrentUser } from "@/modules/auth/session";
import { notificationListQuerySchema } from "@/modules/notifications/schema";
import { listNotifications } from "@/modules/notifications/queries";
import { parseSearchParams } from "@/lib/search-params";
import { Pagination } from "@/components/novel/pagination";
import { NotificationList } from "@/components/notifications/notification-list";

export const metadata: Metadata = {
  title: "Notifications",
  description: "Report resolutions, moderation notices and publish events.",
};

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function NotificationsPage({ searchParams }: Props) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const query = parseSearchParams(notificationListQuerySchema, await searchParams) ??
    notificationListQuerySchema.parse({});
  const feed = await listNotifications(user.id, query);

  return (
    <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
      <header className="mb-6">
        <h1 className="flex items-center gap-2 font-display text-3xl font-semibold tracking-tight text-foreground">
          <Bell className="h-7 w-7 text-[var(--primary)]" aria-hidden /> Notifications
        </h1>
        <p className="mt-1 text-sm text-[var(--muted-foreground)]">
          {feed.unreadCount > 0
            ? `${feed.unreadCount} unread — everything that needs your attention in one place.`
            : "You are all caught up."}
        </p>
      </header>

      <NotificationList items={feed.items} />

      {feed.meta.totalPages > 1 ? (
        <div className="mt-4">
          <Pagination meta={feed.meta} params={{}} basePath="/notifications" />
        </div>
      ) : null}

      <p className="mt-6 text-center text-xs text-[var(--muted-foreground)]">
        Need to flag something?{" "}
        <Link href="/explore" className="text-[var(--primary)] hover:underline">
          Report it from the content page
        </Link>
        .
      </p>
    </div>
  );
}
