"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/cn";
import { siteConfig } from "@/config/site";

/** Primary navigation with active-route highlighting. */
export function NavLinks({ className }: { className?: string }) {
  const pathname = usePathname();

  return (
    <nav className={cn("flex items-center gap-1", className)} aria-label="Primary">
      {siteConfig.nav.map((item) => {
        const target = item.href.split("?")[0];
        const active = pathname === target || (target !== "/" && pathname.startsWith(target));

        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "rounded-md px-3 py-2 text-sm font-medium transition-colors",
              active
                ? "bg-[var(--surface-elevated)] text-foreground"
                : "text-[var(--muted-foreground)] hover:bg-[var(--surface)] hover:text-foreground",
            )}
          >
            {item.title}
          </Link>
        );
      })}
    </nav>
  );
}
