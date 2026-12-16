import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/modules/auth/session";
import { userHasPermission } from "@/modules/auth/permissions";
import { adminUserListQuerySchema } from "@/modules/admin/schema";
import { listUsers } from "@/modules/admin/queries";
import { parseSearchParams } from "@/lib/search-params";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Pagination } from "@/components/novel/pagination";
import { UserRow } from "@/components/admin/users-table";

export const metadata: Metadata = { title: "Users — Admin" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const ROLES = ["READER", "AUTHOR", "TRANSLATOR", "MODERATOR", "ADMIN"] as const;
const STATUSES = ["ACTIVE", "SUSPENDED", "DELETED"] as const;

export default async function AdminUsersPage({ searchParams }: Props) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!userHasPermission(user, "user:manage")) redirect("/admin");

  const sp = await searchParams;
  const query = parseSearchParams(adminUserListQuerySchema, sp) ?? adminUserListQuerySchema.parse({});
  const page = await listUsers(query);

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-semibold text-foreground">User directory</h2>
          <p className="text-sm text-[var(--muted-foreground)]">
            {page.meta.total} account{page.meta.total === 1 ? "" : "s"} · role and status changes are audited
            and revoke sessions.
          </p>
        </div>
      </header>

      {/* Filters */}
      <form method="GET" className="flex flex-wrap items-center gap-2">
        <Input
          name="q"
          defaultValue={query.q ?? ""}
          placeholder="Search name, email or username…"
          className="h-9 w-full max-w-xs text-sm"
        />
        <select
          name="role"
          defaultValue={query.role ?? ""}
          className="h-9 rounded-md border border-[var(--border)] bg-[var(--background)] px-2 text-sm text-foreground"
        >
          <option value="">Any role</option>
          {ROLES.map((role) => (
            <option key={role} value={role}>
              {role}
            </option>
          ))}
        </select>
        <select
          name="status"
          defaultValue={query.status ?? ""}
          className="h-9 rounded-md border border-[var(--border)] bg-[var(--background)] px-2 text-sm text-foreground"
        >
          <option value="">Any status</option>
          {STATUSES.map((status) => (
            <option key={status} value={status}>
              {status}
            </option>
          ))}
        </select>
        <Button type="submit" size="sm" variant="outline">
          Filter
        </Button>
        {query.q || query.role || query.status ? (
          <Link href="/admin/users" className="text-xs text-[var(--primary)] hover:underline">
            Clear
          </Link>
        ) : null}
      </form>

      {page.items.length === 0 ? (
        <p className="rounded-lg border border-dashed border-[var(--border)] p-6 text-sm text-[var(--muted-foreground)]">
          No accounts match those filters.
        </p>
      ) : (
        <ul className="space-y-2">
          {page.items.map((row) => (
            <UserRow key={row.id} user={row} isSelf={row.id === user.id} />
          ))}
        </ul>
      )}

      <div className="flex justify-center">
        <Pagination meta={page.meta} params={sp} basePath="/admin/users" />
      </div>
      <p className="text-center text-xs text-[var(--muted-foreground)]">
        Need to grant or revoke permissions themselves?{" "}
        <Link href="/admin/roles" className="text-[var(--primary)] hover:underline">
          Edit the role matrix
        </Link>
        .
      </p>
    </div>
  );
}
