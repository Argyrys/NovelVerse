"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/cn";

export type AdminTab = { href: string; label: string };

/**
 * Section nav for the admin shell. Tabs are filtered server-side by the
 * viewer's effective permissions, so this only handles active styling.
 */
export function AdminNav({ tabs }: { tabs: AdminTab[] }) {
  const pathname = usePathname();

  return (
    <nav
      className="mb-6 flex flex-wrap gap-1 border-b border-[var(--border)] pb-2"
      aria-label="Admin sections"
    >
      {tabs.map((tab) => {
        const active = tab.href === "/admin" ? pathname === "/admin" : pathname.startsWith(tab.href);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            className={cn(
              "rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
              active
                ? "bg-[var(--primary)]/15 text-[var(--primary)]"
                : "text-[var(--muted-foreground)] hover:bg-[var(--surface)] hover:text-foreground",
            )}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
