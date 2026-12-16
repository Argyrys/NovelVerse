import { describe, expect, it } from "vitest";
import {
  PERMISSIONS,
  permissionsForRole,
  resolvePermissions,
  userHasPermission,
  type PermissionKey,
} from "@/modules/auth/permissions";
import {
  allowsAdminUserEdit,
  knownPermissionKeys,
  nextTakedownStatus,
} from "@/modules/admin/workflow";
import { allowsUserModeration } from "@/modules/moderation/workflow";
import {
  adminUserListQuerySchema,
  adminUserUpdateSchema,
  rolePermissionsUpdateSchema,
  takedownCreateSchema,
  takedownResolveSchema,
} from "@/modules/admin/schema";
import { moderationActionSchema } from "@/modules/moderation/schema";
import { notificationListQuerySchema, notificationUpdateSchema } from "@/modules/notifications/schema";
import { ApiError } from "@/server/api/http";

const ALL_KEYS = Object.keys(PERMISSIONS) as PermissionKey[];

describe("dynamic permission resolution", () => {
  it("falls back to the code defaults when the database has no rows", () => {
    expect(resolvePermissions(permissionsForRole("MODERATOR"), [])).toEqual(
      permissionsForRole("MODERATOR"),
    );
    expect(resolvePermissions([], [])).toEqual([]);
  });

  it("uses known database keys as the authoritative set", () => {
    const grants = resolvePermissions(permissionsForRole("READER"), ["comment:moderate", "report:handle"]);
    expect(grants).toEqual(["comment:moderate", "report:handle"]);
  });

  it("drops unknown or stale keys", () => {
    const grants = resolvePermissions(permissionsForRole("AUTHOR"), ["made:up", "user:manage"]);
    expect(grants).toEqual(["user:manage"]);
  });

  it("checks the resolved set carried on the user", () => {
    expect(userHasPermission({ role: "READER", permissions: ["user:manage"] }, "user:manage")).toBe(true);
    expect(userHasPermission({ role: "READER" }, "user:manage")).toBe(false);
    expect(userHasPermission({ role: "ADMIN" }, "settings:manage")).toBe(true);
    expect(userHasPermission(null, "audit:view")).toBe(false);
  });
});

describe("user moderation gating", () => {
  it("allows warnings always, bans only from ACTIVE, unbans only from SUSPENDED", () => {
    expect(allowsUserModeration("ACTIVE", "WARN")).toBe(true);
    expect(allowsUserModeration("SUSPENDED", "WARN")).toBe(true);
    expect(allowsUserModeration("ACTIVE", "BAN")).toBe(true);
    expect(allowsUserModeration("SUSPENDED", "BAN")).toBe(false);
    expect(allowsUserModeration("DELETED", "BAN")).toBe(false);
    expect(allowsUserModeration("SUSPENDED", "UNBAN")).toBe(true);
    expect(allowsUserModeration("ACTIVE", "UNBAN")).toBe(false);
  });
});

describe("takedown transitions", () => {
  it("walks RECEIVED → UNDER_REVIEW → ACTIONED/REJECTED", () => {
    expect(nextTakedownStatus("RECEIVED", "start")).toBe("UNDER_REVIEW");
    expect(nextTakedownStatus("UNDER_REVIEW", "uphold")).toBe("ACTIONED");
    expect(nextTakedownStatus("RECEIVED", "reject")).toBe("REJECTED");
    expect(nextTakedownStatus("ACTIONED", "reopen")).toBe("UNDER_REVIEW");
    expect(nextTakedownStatus("REJECTED", "reopen")).toBe("UNDER_REVIEW");
  });

  it("rejects invalid moves with 409", () => {
    expect(() => nextTakedownStatus("ACTIONED", "uphold")).toThrowError(ApiError);
    expect(() => nextTakedownStatus("UNDER_REVIEW", "start")).toThrowError(ApiError);
    expect(() => nextTakedownStatus("RECEIVED", "reopen")).toThrowError(ApiError);
    try {
      nextTakedownStatus("ACTIONED", "reject");
      expect.unreachable();
    } catch (err) {
      expect((err as ApiError).status).toBe(409);
    }
  });

  it("prevents self-lockout and validates permission keys", () => {
    expect(allowsAdminUserEdit("admin-1", "admin-1")).toBe(false);
    expect(allowsAdminUserEdit("admin-1", "someone-else")).toBe(true);
    expect(knownPermissionKeys(["user:manage"], ALL_KEYS)).toBe(true);
    expect(knownPermissionKeys(["user:manage", "nope"], ALL_KEYS)).toBe(false);
  });
});

describe("admin schemas", () => {
  it("requires at least one change on a user edit", () => {
    expect(adminUserUpdateSchema.safeParse({}).success).toBe(false);
    expect(adminUserUpdateSchema.safeParse({ role: "MODERATOR" }).success).toBe(true);
    expect(adminUserUpdateSchema.safeParse({ status: "SUSPENDED", reason: "spam" }).success).toBe(true);
    expect(adminUserUpdateSchema.safeParse({ role: "SUPERUSER" }).success).toBe(false);
    expect(adminUserUpdateSchema.safeParse({ status: "BANNED" }).success).toBe(false);
  });

  it("validates directory filters", () => {
    expect(adminUserListQuerySchema.safeParse({ page: "2", pageSize: "20" }).success).toBe(true);
    expect(adminUserListQuerySchema.safeParse({ pageSize: "500" }).success).toBe(false);
    expect(adminUserListQuerySchema.safeParse({ role: "WIZARD" }).success).toBe(false);
  });

  it("accepts any list of permission keys (validated server-side against the matrix)", () => {
    expect(rolePermissionsUpdateSchema.safeParse({ permissions: ["user:manage"] }).success).toBe(true);
    expect(rolePermissionsUpdateSchema.safeParse({ permissions: [] }).success).toBe(true);
    expect(rolePermissionsUpdateSchema.safeParse({ permissions: "user:manage" }).success).toBe(false);
  });

  it("requires a target and a substantive reason on takedown intake", () => {
    const base = {
      reporterName: "Jane Owner",
      reporterEmail: "jane@example.com",
      reason: "This chapter reproduces my copyrighted novel text verbatim without license.",
    };
    expect(takedownCreateSchema.safeParse(base).success).toBe(false); // no target
    expect(takedownCreateSchema.safeParse({ ...base, novelId: "12345678-1234-1234-1234-123456789012" }).success).toBe(true);
    expect(takedownCreateSchema.safeParse({ ...base, sourceUrl: "https://example.com/ch-1" }).success).toBe(true);
    expect(takedownCreateSchema.safeParse({ ...base, reason: "too short" }).success).toBe(false);
    expect(takedownCreateSchema.safeParse({ ...base, reporterEmail: "not-an-email" }).success).toBe(false);
  });

  it("demands a resolution note only when deciding", () => {
    expect(takedownResolveSchema.safeParse({ action: "start" }).success).toBe(true);
    expect(takedownResolveSchema.safeParse({ action: "uphold" }).success).toBe(false);
    expect(takedownResolveSchema.safeParse({ action: "uphold", note: "verified" }).success).toBe(true);
    expect(takedownResolveSchema.safeParse({ action: "reject", note: "no violation" }).success).toBe(true);
  });
});

describe("moderation action schema (Phase 8 user actions)", () => {
  const base = { targetId: "4SgEkAZWwtXWN2dzLa8f21bsVQTStoNH" };

  it("keeps content actions off users and user actions off content", () => {
    expect(moderationActionSchema.safeParse({ ...base, targetType: "USER", action: "HIDE" }).success).toBe(false);
    expect(moderationActionSchema.safeParse({ ...base, targetType: "COMMENT", action: "BAN" }).success).toBe(false);
    expect(moderationActionSchema.safeParse({ ...base, targetType: "USER", action: "UNBAN" }).success).toBe(true);
  });

  it("requires a reason for warnings and bans", () => {
    expect(moderationActionSchema.safeParse({ ...base, targetType: "USER", action: "WARN" }).success).toBe(false);
    expect(
      moderationActionSchema.safeParse({ ...base, targetType: "USER", action: "WARN", reason: "spam" }).success,
    ).toBe(true);
    expect(moderationActionSchema.safeParse({ ...base, targetType: "USER", action: "BAN" }).success).toBe(false);
    expect(
      moderationActionSchema.safeParse({ ...base, targetType: "USER", action: "BAN", reason: "ban evasion" }).success,
    ).toBe(true);
    expect(moderationActionSchema.safeParse({ ...base, targetType: "USER", action: "UNBAN" }).success).toBe(true);
  });
});

describe("notification schemas", () => {
  it("parses list filters with defaults", () => {
    expect(notificationListQuerySchema.parse({})).toEqual({ page: 1, pageSize: 20 });
    expect(notificationListQuerySchema.parse({ unread: "true", pageSize: "10" })).toEqual({
      page: 1,
      pageSize: 10,
      unread: true,
    });
    expect(notificationListQuerySchema.safeParse({ pageSize: "999" }).success).toBe(false);
  });

  it("accepts boolean and string read flags", () => {
    expect(notificationUpdateSchema.parse({ read: "true" })).toEqual({ read: true });
    expect(notificationUpdateSchema.parse({ read: false })).toEqual({ read: false });
    expect(notificationUpdateSchema.safeParse({ read: "maybe" }).success).toBe(false);
  });
});
