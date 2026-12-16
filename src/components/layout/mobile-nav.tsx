"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, X } from "lucide-react";
import { siteConfig } from "@/config/site";
import { AuthButtons, UserMenu } from "./user-menu";
import { SearchForm } from "./search-form";
import { cn } from "@/lib/cn";

type Props = {
  user: { name: string; email: string; image: string | null; role: string } | null;
  canModerate?: boolean;
  canAdmin?: boolean;
};

/** Slide-down navigation for small screens. */
export function MobileNav({ user, canModerate = false, canAdmin = false }: Props) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();

  const close = () => setOpen(false);

  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [open]);

  return (
    <div className="lg:hidden">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-label={open ? "Close menu" : "Open menu"}
        className="flex h-10 w-10 items-center justify-center rounded-md border border-[var(--border)] text-[var(--muted-foreground)] transition-colors hover:text-foreground"
      >
        {open ? <X className="h-5 w-5" aria-hidden /> : <Menu className="h-5 w-5" aria-hidden />}
      </button>

      {open && (
        <div className="fixed inset-x-0 top-16 z-40 border-b border-[var(--border)] bg-[var(--background)] px-4 py-4 shadow-2xl shadow-black/50 animate-fade-in-up lg:hidden">
          <SearchForm compact className="mb-3" />
          <nav className="flex flex-col gap-1" aria-label="Mobile">
            {siteConfig.nav.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={close}
                className={cn(
                  "rounded-md px-3 py-2.5 text-sm font-medium transition-colors",
                  pathname === item.href.split("?")[0]
                    ? "bg-[var(--surface-elevated)] text-foreground"
                    : "text-[var(--muted-foreground)] hover:bg-[var(--surface)] hover:text-foreground",
                )}
              >
                {item.title}
              </Link>
            ))}
          </nav>
          <div className="mt-4 border-t border-[var(--border)] pt-4">
            {user ? (
              <UserMenu user={user} canModerate={canModerate} canAdmin={canAdmin} />
            ) : (
              <AuthButtons />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
