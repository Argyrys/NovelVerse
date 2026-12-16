import Link from "next/link";
import { redirect } from "next/navigation";
import { LayoutDashboard } from "lucide-react";
import { getCurrentUser } from "@/modules/auth/session";
import { userHasPermission } from "@/modules/auth/permissions";
import { EmptyState } from "@/components/ui/empty-state";
import { AdminNav, type AdminTab } from "@/components/admin/admin-nav";

/**
 * Admin shell: one gate for the whole area (any admin-ish permission), with
 * individual sections still checking their own permission server-side.
 */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const canManageUsers = userHasPermission(user, "user:manage");
  const canHandleTakedowns = userHasPermission(user, "takedown:handle");
  const canViewAudit = userHasPermission(user, "audit:view");

  if (!canManageUsers && !canHandleTakedowns && !canViewAudit) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6">
        <EmptyState
          icon={LayoutDashboard}
          title="Admins only"
          description="The admin dashboard is available to admin and moderator accounts."
        />
        <div className="mt-4 text-center">
          <Link href="/" className="text-sm text-[var(--primary)] hover:underline">
            Back home
          </Link>
        </div>
      </div>
    );
  }

  const tabs: AdminTab[] = [{ href: "/admin", label: "Overview" }];
  if (canManageUsers) {
    tabs.push({ href: "/admin/users", label: "Users" }, { href: "/admin/roles", label: "Roles" });
  }
  if (canHandleTakedowns) tabs.push({ href: "/admin/takedowns", label: "Takedowns" });
  if (canViewAudit) tabs.push({ href: "/admin/audit", label: "Audit log" });

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <header className="mb-6">
        <h1 className="flex items-center gap-2 font-display text-3xl font-semibold tracking-tight text-foreground">
          <LayoutDashboard className="h-7 w-7 text-[var(--primary)]" aria-hidden /> Admin dashboard
        </h1>
        <p className="mt-1 text-sm text-[var(--muted-foreground)]">
          Accounts, permissions, copyright requests and the audit trail. Every change here is recorded.
        </p>
      </header>
      <AdminNav tabs={tabs} />
      {children}
    </div>
  );
}
