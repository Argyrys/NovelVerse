import { userHasPermission } from "@/modules/auth/permissions";
import type { CurrentUser } from "@/modules/auth/session";
import { isNovelOwner } from "@/modules/novels/authoring";

/**
 * Translation workspace access rules (server-side enforcement).
 *
 *  - `translation:submit` (TRANSLATOR, ADMIN) may start projects and edit
 *    chapter translations on any novel.
 *  - `translation:review` (ADMIN) or the novel's owning author may approve,
 *    reject, publish and reopen translations.
 *  - Creators may delete their own project while nothing is published.
 */

export type TranslationAccess = {
  canCreate: boolean;
  canEdit: boolean;
  canReview: boolean;
  canDelete: boolean;
};

export function canCreateTranslation(user: CurrentUser | null): boolean {
  if (!user) return false;
  return userHasPermission(user, "translation:submit");
}

export function translationAccess(
  user: CurrentUser | null,
  novel: { ownerId: string | null },
  createdById: string | null,
): TranslationAccess {
  const submitter = !!user && userHasPermission(user, "translation:submit");
  const reviewer = !!user && userHasPermission(user, "translation:review");
  const owner = isNovelOwner(user, novel);
  const creator = !!user && user.id === createdById;

  return {
    canCreate: submitter || owner,
    canEdit: submitter || owner,
    canReview: reviewer || owner,
    // Deleting your own project still requires an active submit permission —
    // a downgraded role must not retain destructive rights.
    canDelete: reviewer || owner || (creator && submitter),
  };
}

/**
 * Visibility of a translation project: its creator, the novel's owning author
 * and reviewers. Other translators discover novels through the create flow
 * (duplicates are blocked server-side), not by browsing each other's work.
 */
export function canViewTranslation(
  user: CurrentUser | null,
  novel: { ownerId: string | null },
  createdById: string | null,
): boolean {
  if (!user) return false;
  const submitter = userHasPermission(user, "translation:submit");
  const reviewer = userHasPermission(user, "translation:review");
  const owner = isNovelOwner(user, novel);
  const creator = user.id === createdById;
  return reviewer || owner || (creator && submitter);
}
