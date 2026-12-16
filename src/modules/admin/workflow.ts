import { ApiError } from "@/server/api/http";
import type { TakedownStatus } from "@prisma/client";

/**
 * Pure admin-side state machines (unit-tested, no I/O).
 *
 * Takedown requests move `RECEIVED → UNDER_REVIEW → ACTIONED|REJECTED`;
 * rejecting is allowed straight from RECEIVED (obvious spam), and a decision
 * can be reopened back to UNDER_REVIEW if new evidence arrives.
 */

export type TakedownAction = "start" | "reopen" | "uphold" | "reject";

const TAKEDOWN_TRANSITIONS: Record<TakedownAction, { from: TakedownStatus[]; to: TakedownStatus }> = {
  start: { from: ["RECEIVED"], to: "UNDER_REVIEW" },
  reopen: { from: ["ACTIONED", "REJECTED"], to: "UNDER_REVIEW" },
  uphold: { from: ["RECEIVED", "UNDER_REVIEW"], to: "ACTIONED" },
  reject: { from: ["RECEIVED", "UNDER_REVIEW"], to: "REJECTED" },
};

/** Move a takedown request. Throws 409 when the move is not allowed. */
export function nextTakedownStatus(current: TakedownStatus, action: TakedownAction): TakedownStatus {
  const transition = TAKEDOWN_TRANSITIONS[action];
  if (!transition || !transition.from.includes(current)) {
    throw ApiError.conflict(`A request in “${current}” state cannot be ${action}ed.`);
  }
  return transition.to;
}

/**
 * Guard rails for admin edits of a user account:
 *  - admins cannot change their own role or status (self-lockout protection);
 *  - a role may only be granted permissions that exist in the matrix.
 */
export function allowsAdminUserEdit(actorId: string, targetId: string): boolean {
  return actorId !== targetId;
}

export function knownPermissionKeys(keys: readonly string[], all: readonly string[]): boolean {
  return keys.every((key) => all.includes(key));
}
