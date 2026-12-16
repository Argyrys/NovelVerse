import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/modules/auth/session";
import { userHasPermission } from "@/modules/auth/permissions";
import { getRoleMatrix } from "@/modules/admin/queries";
import { RoleEditor } from "@/components/admin/role-editor";

export const metadata: Metadata = { title: "Roles — Admin" };

/** Role × permission matrix, persisted into `RolePermission` on save. */
export default async function AdminRolesPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!userHasPermission(user, "user:manage")) redirect("/admin");

  const matrix = await getRoleMatrix();

  return (
    <div className="space-y-4">
      <header>
        <h2 className="font-display text-lg font-semibold text-foreground">Roles & permissions</h2>
        <p className="text-sm text-[var(--muted-foreground)]">
          The effective matrix the server enforces on every request — code defaults overlaid with these
          persisted grants. Changes apply immediately.
        </p>
      </header>
      <RoleEditor matrix={matrix} />
    </div>
  );
}
