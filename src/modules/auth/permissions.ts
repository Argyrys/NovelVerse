import type { UserRole } from "@prisma/client";

/**
 * Role/permission matrix.
 *
 * The server enforces these rules on every mutation. Two sources exist:
 *
 *  1. the static defaults below — the safe, code-defined matrix used on fresh
 *     installs and as the fallback whenever the database has no rows;
 *  2. `RolePermission` rows — the persisted matrix the admin panel edits, so
 *     admins can grant (or revoke) permissions without code changes.
 *
 * Resolution lives in `role-permissions.ts` (server-only, cached); every
 * request-time check goes through `userHasPermission`, which reads the
 * resolved set carried on `CurrentUser.permissions`.
 */

export const PERMISSIONS = {
  "novel:create": "Create and publish original novels",
  "novel:edit-own": "Edit own novels and chapters",
  "novel:manage-any": "Edit or remove any novel",
  "chapter:publish": "Publish and schedule chapters",
  "translation:submit": "Submit translation drafts",
  "translation:review": "Review and approve translations",
  "comment:moderate": "Hide or remove comments and reviews",
  "report:handle": "Review and resolve user reports",
  "takedown:handle": "Review copyright takedown requests",
  "user:manage": "Manage user accounts and roles",
  "source:manage": "Manage external source integrations",
  "jobs:inspect": "Inspect background jobs",
  "audit:view": "Read audit logs",
  "settings:manage": "Change system settings",
} as const;

export type PermissionKey = keyof typeof PERMISSIONS;

const ROLE_PERMISSIONS: Record<UserRole, PermissionKey[]> = {
  GUEST: [],
  READER: [],
  AUTHOR: ["novel:create", "novel:edit-own", "chapter:publish"],
  TRANSLATOR: ["novel:edit-own", "translation:submit"],
  MODERATOR: [
    "comment:moderate",
    "report:handle",
    "takedown:handle",
    "novel:manage-any",
    "audit:view",
  ],
  ADMIN: Object.keys(PERMISSIONS) as PermissionKey[],
};

/** Code-defined defaults for a role (fresh install / no database rows). */
export function permissionsForRole(role: UserRole): PermissionKey[] {
  return ROLE_PERMISSIONS[role] ?? [];
}

/** Default-matrix check. Prefer `userHasPermission` for request-time gates. */
export function roleHasPermission(role: UserRole, permission: PermissionKey): boolean {
  return permissionsForRole(role).includes(permission);
}

/**
 * Merge persisted `RolePermission` keys over the defaults. Known database keys
 * win when any exist (the admin panel is the source of truth once seeded);
 * unknown/stale keys are dropped, and an empty or unusable set falls back to
 * the code defaults so a bad edit can never lock a role out entirely.
 */
export function resolvePermissions(
  defaults: PermissionKey[],
  overrides: readonly string[],
): PermissionKey[] {
  const known = [
    ...new Set(
      overrides.filter((key): key is PermissionKey =>
        Object.prototype.hasOwnProperty.call(PERMISSIONS, key),
      ),
    ),
  ];
  return known.length > 0 ? known : defaults;
}

/**
 * Request-time permission gate. `permissions` is resolved once per request in
 * `getCurrentUser()`; the defaults are used for fixtures or stale payloads.
 */
export function userHasPermission(
  user: { role: UserRole; permissions?: PermissionKey[] } | null,
  permission: PermissionKey,
): boolean {
  if (!user) return false;
  const effective = user.permissions ?? permissionsForRole(user.role);
  return effective.includes(permission);
}

/** Roles that may access the author studio. */
export function canAccessStudio(role: UserRole): boolean {
  return roleHasPermission(role, "novel:create");
}

/** Roles that may access the admin panel. */
export function canAccessAdmin(role: UserRole): boolean {
  return roleHasPermission(role, "user:manage");
}
