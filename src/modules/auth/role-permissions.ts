import "server-only";
import type { UserRole } from "@prisma/client";
import { prisma } from "@/server/db/prisma";
import {
  permissionsForRole,
  resolvePermissions,
  type PermissionKey,
} from "./permissions";

/**
 * Server-side permission resolution: code defaults overlaid with the
 * `RolePermission` rows the admin panel edits.
 *
 * Results are cached in-process per role (short TTL) because permission sets
 * are per-role, not per-user — a request only ever needs one of six values.
 * Writes through the admin API call `invalidateRolePermissions` so edits take
 * effect immediately on this instance.
 */

const CACHE_TTL_MS = 15_000;

const cache = new Map<UserRole, { value: PermissionKey[]; expiresAt: number }>();

export async function getRolePermissions(role: UserRole): Promise<PermissionKey[]> {
  const hit = cache.get(role);
  if (hit && hit.expiresAt > Date.now()) return hit.value;

  let value: PermissionKey[];
  try {
    const rows = await prisma.rolePermission.findMany({
      where: { role },
      include: { permission: { select: { key: true } } },
    });
    value = resolvePermissions(
      permissionsForRole(role),
      rows.map((row) => row.permission.key),
    );
  } catch {
    // Unreachable database → fall back to the safe code defaults.
    value = permissionsForRole(role);
  }

  cache.set(role, { value, expiresAt: Date.now() + CACHE_TTL_MS });
  return value;
}

/** Drop cached entries after a permission edit (one role, or all). */
export function invalidateRolePermissions(role?: UserRole): void {
  if (role) cache.delete(role);
  else cache.clear();
}
