import { describe, expect, it } from "vitest";
import {
  canAccessAdmin,
  canAccessStudio,
  permissionsForRole,
  roleHasPermission,
} from "@/modules/auth/permissions";

describe("role permissions", () => {
  it("gives readers no elevated permissions", () => {
    expect(permissionsForRole("READER")).toEqual([]);
    expect(permissionsForRole("GUEST")).toEqual([]);
  });

  it("lets authors create and publish their own work only", () => {
    expect(roleHasPermission("AUTHOR", "novel:create")).toBe(true);
    expect(roleHasPermission("AUTHOR", "chapter:publish")).toBe(true);
    expect(roleHasPermission("AUTHOR", "user:manage")).toBe(false);
    expect(roleHasPermission("AUTHOR", "report:handle")).toBe(false);
  });

  it("scopes moderators to moderation duties", () => {
    expect(roleHasPermission("MODERATOR", "report:handle")).toBe(true);
    expect(roleHasPermission("MODERATOR", "comment:moderate")).toBe(true);
    expect(roleHasPermission("MODERATOR", "user:manage")).toBe(false);
    expect(roleHasPermission("MODERATOR", "source:manage")).toBe(false);
  });

  it("grants admins every permission", () => {
    expect(roleHasPermission("ADMIN", "user:manage")).toBe(true);
    expect(roleHasPermission("ADMIN", "settings:manage")).toBe(true);
    expect(canAccessAdmin("ADMIN")).toBe(true);
    expect(canAccessAdmin("MODERATOR")).toBe(false);
  });

  it("controls studio access", () => {
    expect(canAccessStudio("AUTHOR")).toBe(true);
    expect(canAccessStudio("TRANSLATOR")).toBe(false);
    expect(canAccessStudio("READER")).toBe(false);
  });
});
