import type { PaginationMeta } from "@/server/api/http";
import type { PermissionKey } from "@/modules/auth/permissions";

/** DTOs for the admin dashboard. */

export type AdminOverviewDTO = {
  users: { total: number; active: number; suspended: number; byRole: Record<string, number> };
  content: { novels: number; chapters: number; reviews: number; comments: number };
  moderation: { openReports: number; reviewingReports: number; hiddenContent: number; actions7d: number };
  takedowns: { pending: number; total: number };
};

export type AdminUserDTO = {
  id: string;
  name: string;
  email: string;
  username: string | null;
  role: string;
  status: string;
  bannedAt: Date | null;
  lastLoginAt: Date | null;
  createdAt: Date;
  novelCount: number;
};

export type AdminUserListDTO = {
  items: AdminUserDTO[];
  meta: PaginationMeta;
};

export type RoleMatrixDTO = {
  permissions: Array<{ key: PermissionKey; description: string; category: string }>;
  roles: Record<string, { grants: PermissionKey[]; source: "database" | "default" }>;
};

export type TakedownDTO = {
  id: string;
  reporterName: string;
  reporterEmail: string;
  reporterRole: string | null;
  reason: string;
  sourceUrl: string | null;
  evidenceUrl: string | null;
  status: string;
  resolutionNotes: string | null;
  novel: { id: string; title: string; slug: string } | null;
  chapterId: string | null;
  handledBy: { id: string; name: string } | null;
  createdAt: Date;
  resolvedAt: Date | null;
};

export type TakedownListDTO = {
  items: TakedownDTO[];
  meta: PaginationMeta;
  stats: Record<TakedownStatusKey, number>;
};

type TakedownStatusKey = "RECEIVED" | "UNDER_REVIEW" | "ACTIONED" | "REJECTED" | "WITHDRAWN";

export type AuditLogDTO = {
  id: string;
  action: string;
  targetType: string;
  targetId: string | null;
  metadata: unknown;
  ip: string | null;
  createdAt: Date;
  actor: { id: string; name: string; role: string } | null;
};

export type AuditLogListDTO = {
  items: AuditLogDTO[];
  meta: PaginationMeta;
};
