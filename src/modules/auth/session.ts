import "server-only";

import { headers } from "next/headers";
import { auth } from "@/server/auth/auth";
import { prisma } from "@/server/db/prisma";
import { ApiError } from "@/server/api/http";
import { Prisma, type UserRole, type UserStatus } from "@prisma/client";
import { getRolePermissions } from "@/modules/auth/role-permissions";
import { userHasPermission, type PermissionKey } from "@/modules/auth/permissions";

/**
 * Session + authorization helpers.
 *
 * Every authorization decision re-reads the user (and role) from the
 * database — session payloads are never trusted for privilege decisions.
 */

export type CurrentUser = {
  id: string;
  email: string;
  name: string;
  username: string | null;
  role: UserRole;
  status: UserStatus;
  image: string | null;
  authorId: string | null;
  authorSlug: string | null;
  /** Effective permissions (code defaults + `RolePermission` overrides). */
  permissions: PermissionKey[];
};

const userWithAuthor = Prisma.validator<Prisma.UserInclude>()({ author: { select: { id: true, slug: true } } });

async function toCurrentUser(
  user: Prisma.UserGetPayload<{ include: typeof userWithAuthor }>,
): Promise<CurrentUser> {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    username: user.username,
    role: user.role,
    status: user.status,
    image: user.image,
    authorId: user.author?.id ?? null,
    authorSlug: user.author?.slug ?? null,
    permissions: await getRolePermissions(user.role),
  };
}

/** Returns the authenticated user (with role) or `null` for guests. */
export async function getCurrentUser(): Promise<CurrentUser | null> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return null;

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    include: userWithAuthor,
  });

  if (!user || user.status !== "ACTIVE" || user.deletedAt) return null;
  return toCurrentUser(user);
}

/** Same as `getCurrentUser` but throws a 401 API error when missing. */
export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) throw ApiError.unauthorized();
  return user;
}

/** Require one of the given roles (server-side enforcement). */
export async function requireRole(...roles: UserRole[]): Promise<CurrentUser> {
  const user = await requireUser();
  if (!roles.includes(user.role)) {
    throw ApiError.forbidden(`This action requires the ${roles.join(" or ")} role.`);
  }
  return user;
}

/**
 * Require an effective permission (code defaults + `RolePermission` overrides).
 * Preferred over `requireRole` for anything the admin panel can reconfigure.
 */
export async function requirePermission(permission: PermissionKey): Promise<CurrentUser> {
  const user = await requireUser();
  if (!userHasPermission(user, permission)) {
    throw ApiError.forbidden("You do not have permission to perform this action.");
  }
  return user;
}

/** Role helpers (used by UI and server checks). */
export function hasRole(user: CurrentUser | null, ...roles: UserRole[]): boolean {
  return !!user && roles.includes(user.role);
}

export function isStaff(user: CurrentUser | null): boolean {
  return hasRole(user, "MODERATOR", "ADMIN");
}
