import type { Prisma, UserRole } from "@prisma/client";
import { ApiError, paginationMeta } from "@/server/api/http";
import { prisma } from "@/server/db/prisma";
import {
  PERMISSIONS,
  permissionsForRole,
  resolvePermissions,
  type PermissionKey,
} from "@/modules/auth/permissions";
import { invalidateRolePermissions } from "@/modules/auth/role-permissions";
import type { CurrentUser } from "@/modules/auth/session";
import { allowsAdminUserEdit, nextTakedownStatus } from "./workflow";
import type {
  AdminUserListQuery,
  AdminUserUpdateInput,
  RolePermissionsUpdateInput,
  TakedownResolveInput,
} from "./schema";
import type {
  AdminOverviewDTO,
  AdminUserListDTO,
  AuditLogListDTO,
  RoleMatrixDTO,
  TakedownDTO,
  TakedownListDTO,
} from "./types";

/** Roles that can hold persisted permissions (GUEST never has an account). */
export const EDITABLE_ROLES: UserRole[] = ["READER", "AUTHOR", "TRANSLATOR", "MODERATOR", "ADMIN"];

// ---------------------------------------------------------------------------
// Overview
// ---------------------------------------------------------------------------

export async function getAdminOverview(): Promise<AdminOverviewDTO> {
  const [
    totalUsers,
    activeUsers,
    suspendedUsers,
    roleGroups,
    novels,
    chapters,
    reviews,
    comments,
    openReports,
    reviewingReports,
    hiddenComments,
    hiddenReviews,
    actions7d,
    pendingTakedowns,
    totalTakedowns,
  ] = await Promise.all([
    prisma.user.count({ where: { deletedAt: null } }),
    prisma.user.count({ where: { status: "ACTIVE", deletedAt: null } }),
    prisma.user.count({ where: { status: "SUSPENDED", deletedAt: null } }),
    prisma.user.groupBy({ by: ["role"], where: { deletedAt: null }, _count: { _all: true } }),
    prisma.novel.count({ where: { deletedAt: null } }),
    prisma.chapter.count({ where: { deletedAt: null } }),
    prisma.review.count({ where: { deletedAt: null } }),
    prisma.comment.count({ where: { deletedAt: null } }),
    prisma.report.count({ where: { status: "OPEN" } }),
    prisma.report.count({ where: { status: "REVIEWING" } }),
    prisma.comment.count({ where: { status: "HIDDEN", deletedAt: null } }),
    prisma.review.count({ where: { status: "HIDDEN", deletedAt: null } }),
    prisma.moderationAction.count({ where: { createdAt: { gte: daysAgo(7) } } }),
    prisma.takedownRequest.count({ where: { status: { in: ["RECEIVED", "UNDER_REVIEW"] } } }),
    prisma.takedownRequest.count(),
  ]);

  const byRole: Record<string, number> = {};
  for (const group of roleGroups) byRole[group.role] = group._count._all;

  return {
    users: { total: totalUsers, active: activeUsers, suspended: suspendedUsers, byRole },
    content: { novels, chapters, reviews, comments },
    moderation: {
      openReports,
      reviewingReports,
      hiddenContent: hiddenComments + hiddenReviews,
      actions7d,
    },
    takedowns: { pending: pendingTakedowns, total: totalTakedowns },
  };
}

function daysAgo(days: number): Date {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000);
}

// ---------------------------------------------------------------------------
// Users
// ---------------------------------------------------------------------------

export async function listUsers(query: AdminUserListQuery): Promise<AdminUserListDTO> {
  const where: Prisma.UserWhereInput = {
    deletedAt: null,
    ...(query.role ? { role: query.role } : {}),
    ...(query.status ? { status: query.status } : {}),
    ...(query.q
      ? {
          OR: [
            { name: { contains: query.q, mode: "insensitive" } },
            { email: { contains: query.q, mode: "insensitive" } },
            { username: { contains: query.q, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const [rows, total] = await Promise.all([
    prisma.user.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
      select: {
        id: true,
        name: true,
        email: true,
        username: true,
        role: true,
        status: true,
        bannedAt: true,
        lastLoginAt: true,
        createdAt: true,
        author: { select: { _count: { select: { novels: true } } } },
      },
    }),
    prisma.user.count({ where }),
  ]);

  return {
    items: rows.map((row) => ({
      id: row.id,
      name: row.name,
      email: row.email,
      username: row.username,
      role: row.role,
      status: row.status,
      bannedAt: row.bannedAt,
      lastLoginAt: row.lastLoginAt,
      createdAt: row.createdAt,
      novelCount: row.author?._count.novels ?? 0,
    })),
    meta: paginationMeta(query.page, query.pageSize, total),
  };
}

/**
 * Admin edit of a user's role and/or status. Every change is audited, and a
 * status change to anything but ACTIVE revokes the target's sessions so the
 * suspension lands immediately.
 */
export async function updateUserByAdmin(
  actor: CurrentUser,
  targetId: string,
  input: AdminUserUpdateInput,
): Promise<{ id: string; role: UserRole; status: string; sessionsRevoked: number }> {
  if (!allowsAdminUserEdit(actor.id, targetId)) {
    throw ApiError.badRequest("You cannot change your own role or status.");
  }

  const target = await prisma.user.findUnique({
    where: { id: targetId },
    select: { id: true, role: true, status: true, deletedAt: true },
  });
  if (!target || target.deletedAt) throw ApiError.notFound("User not found.");

  if (input.role === "ADMIN" && target.role !== "ADMIN") {
    const admins = await prisma.user.count({ where: { role: "ADMIN", deletedAt: null } });
    if (admins <= 1) throw ApiError.conflict("There must always be at least one admin.");
  }

  const data: Prisma.UserUpdateInput = {};
  if (input.role && input.role !== target.role) data.role = input.role;
  if (input.status && input.status !== target.status) {
    data.status = input.status;
    data.bannedAt = input.status === "SUSPENDED" ? target.status === "ACTIVE" ? new Date() : undefined : null;
  }

  if (Object.keys(data).length === 0) {
    throw ApiError.badRequest("Nothing to change.");
  }

  const updated = await prisma.user.update({
    where: { id: target.id },
    data,
    select: { id: true, role: true, status: true },
  });

  let sessionsRevoked = 0;
  if (data.status && input.status !== "ACTIVE") {
    sessionsRevoked = (await prisma.session.deleteMany({ where: { userId: target.id } })).count;
  }

  await prisma.auditLog.create({
    data: {
      actorId: actor.id,
      action: "user.update",
      targetType: "USER",
      targetId: target.id,
      metadata: {
        role: { from: target.role, to: updated.role },
        status: { from: target.status, to: updated.status },
        reason: input.reason ?? null,
        sessionsRevoked,
      },
    },
  });

  return { ...updated, sessionsRevoked };
}

// ---------------------------------------------------------------------------
// Roles & permissions
// ---------------------------------------------------------------------------

export async function getRoleMatrix(): Promise<RoleMatrixDTO> {
  const rows = await prisma.rolePermission.findMany({
    where: { role: { in: EDITABLE_ROLES } },
    include: { permission: { select: { key: true } } },
  });

  const byRole = new Map<UserRole, string[]>();
  for (const row of rows) {
    const list = byRole.get(row.role) ?? [];
    list.push(row.permission.key);
    byRole.set(row.role, list);
  }

  const roles: RoleMatrixDTO["roles"] = {};
  for (const role of EDITABLE_ROLES) {
    const dbKeys = byRole.get(role) ?? [];
    const knownDbKeys = dbKeys.filter((key) =>
      Object.prototype.hasOwnProperty.call(PERMISSIONS, key),
    );
    roles[role] = {
      grants: resolvePermissions(permissionsForRole(role), dbKeys),
      source: knownDbKeys.length > 0 ? "database" : "default",
    };
  }

  return {
    permissions: Object.entries(PERMISSIONS).map(([key, description]) => ({
      key: key as PermissionKey,
      description,
      category: key.split(":")[0],
    })),
    roles,
  };
}

/** Replace a role's persisted grants (the admin panel is then the source of truth). */
export async function setRolePermissions(
  actor: CurrentUser,
  role: UserRole,
  input: RolePermissionsUpdateInput,
): Promise<{ role: UserRole; grants: PermissionKey[] }> {
  if (!EDITABLE_ROLES.includes(role)) throw ApiError.badRequest("That role cannot be edited.");

  const unique = [...new Set(input.permissions)];
  const valid = unique.filter((key): key is PermissionKey =>
    Object.prototype.hasOwnProperty.call(PERMISSIONS, key),
  );
  if (valid.length !== unique.length) {
    throw ApiError.badRequest("Unknown permission key in the request.");
  }

  const permissionRows = await prisma.permission.findMany({
    where: { key: { in: valid } },
    select: { id: true, key: true },
  });

  await prisma.$transaction([
    prisma.rolePermission.deleteMany({ where: { role } }),
    prisma.rolePermission.createMany({
      data: permissionRows.map((permission) => ({ role, permissionId: permission.id })),
    }),
  ]);
  invalidateRolePermissions(role);

  await prisma.auditLog.create({
    data: {
      actorId: actor.id,
      action: "role.permissions_updated",
      targetType: "ROLE",
      targetId: role,
      metadata: { grants: valid },
    },
  });

  return { role, grants: valid };
}

// ---------------------------------------------------------------------------
// Takedown requests
// ---------------------------------------------------------------------------

function takedownDTO(row: {
  id: string;
  reporterName: string;
  reporterEmail: string;
  reporterRole: string | null;
  reason: string;
  sourceUrl: string | null;
  evidenceUrl: string | null;
  status: string;
  resolutionNotes: string | null;
  chapterId: string | null;
  createdAt: Date;
  resolvedAt: Date | null;
  novel: { id: string; title: string; slug: string } | null;
  handledBy: { id: string; name: string } | null;
}): TakedownDTO {
  return { ...row };
}

export async function listTakedowns(query: {
  status?: string;
  page: number;
  pageSize: number;
}): Promise<TakedownListDTO> {
  const where: Prisma.TakedownRequestWhereInput = query.status
    ? { status: query.status as never }
    : {};

  const [rows, total, received, reviewing, actioned, rejected, withdrawn] = await Promise.all([
    prisma.takedownRequest.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
      include: {
        novel: { select: { id: true, title: true, slug: true } },
        handledBy: { select: { id: true, name: true } },
      },
    }),
    prisma.takedownRequest.count({ where }),
    prisma.takedownRequest.count({ where: { status: "RECEIVED" } }),
    prisma.takedownRequest.count({ where: { status: "UNDER_REVIEW" } }),
    prisma.takedownRequest.count({ where: { status: "ACTIONED" } }),
    prisma.takedownRequest.count({ where: { status: "REJECTED" } }),
    prisma.takedownRequest.count({ where: { status: "WITHDRAWN" } }),
  ]);

  return {
    items: rows.map(takedownDTO),
    meta: paginationMeta(query.page, query.pageSize, total),
    stats: {
      RECEIVED: received,
      UNDER_REVIEW: reviewing,
      ACTIONED: actioned,
      REJECTED: rejected,
      WITHDRAWN: withdrawn,
    },
  };
}

export async function resolveTakedown(
  actor: CurrentUser,
  id: string,
  input: TakedownResolveInput,
): Promise<TakedownDTO> {
  const row = await prisma.takedownRequest.findUnique({
    where: { id },
    include: {
      novel: { select: { id: true, title: true, slug: true } },
      handledBy: { select: { id: true, name: true } },
    },
  });
  if (!row) throw ApiError.notFound("Takedown request not found.");

  const status = nextTakedownStatus(row.status, input.action);
  const resolved = status === "ACTIONED" || status === "REJECTED";

  const updated = await prisma.takedownRequest.update({
    where: { id: row.id },
    data: {
      status,
      handledBy: { connect: { id: actor.id } },
      ...(resolved
        ? { resolvedAt: new Date(), resolutionNotes: input.note ?? row.resolutionNotes }
        : { resolvedAt: null }),
    },
    include: {
      novel: { select: { id: true, title: true, slug: true } },
      handledBy: { select: { id: true, name: true } },
    },
  });

  await prisma.auditLog.create({
    data: {
      actorId: actor.id,
      action: `takedown.${input.action}`,
      targetType: "TAKEDOWN",
      targetId: row.id,
      metadata: { status, note: input.note ?? null },
    },
  });

  return takedownDTO(updated);
}

/** Public intake — anyone may file a copyright takedown request. */
export async function createTakedownRequest(
  input: {
    reporterName: string;
    reporterEmail: string;
    reporterRole?: string;
    novelId?: string;
    chapterId?: string;
    sourceUrl?: string;
    reason: string;
    evidenceUrl?: string;
  },
  ip?: string | null,
): Promise<{ id: string; status: string }> {
  const row = await prisma.takedownRequest.create({
    data: {
      reporterName: input.reporterName,
      reporterEmail: input.reporterEmail,
      reporterRole: input.reporterRole ?? null,
      novelId: input.novelId ?? null,
      chapterId: input.chapterId ?? null,
      sourceUrl: input.sourceUrl ?? null,
      reason: input.reason,
      evidenceUrl: input.evidenceUrl ?? null,
      status: "RECEIVED",
    },
    select: { id: true, status: true },
  });

  await prisma.auditLog.create({
    data: {
      actorId: null,
      action: "takedown.received",
      targetType: "TAKEDOWN",
      targetId: row.id,
      metadata: { email: input.reporterEmail, ip: ip ?? null },
    },
  });

  return row;
}

// ---------------------------------------------------------------------------
// Audit log
// ---------------------------------------------------------------------------

export async function listAuditLogs(query: {
  action?: string;
  targetType?: string;
  page: number;
  pageSize: number;
}): Promise<AuditLogListDTO> {
  const where: Prisma.AuditLogWhereInput = {
    ...(query.action ? { action: { contains: query.action, mode: "insensitive" } } : {}),
    ...(query.targetType ? { targetType: query.targetType } : {}),
  };

  const [rows, total] = await Promise.all([
    prisma.auditLog.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
      include: { actor: { select: { id: true, name: true, role: true } } },
    }),
    prisma.auditLog.count({ where }),
  ]);

  return {
    items: rows.map((row) => ({
      id: row.id,
      action: row.action,
      targetType: row.targetType,
      targetId: row.targetId,
      metadata: row.metadata,
      ip: row.ip,
      createdAt: row.createdAt,
      actor: row.actor,
    })),
    meta: paginationMeta(query.page, query.pageSize, total),
  };
}
