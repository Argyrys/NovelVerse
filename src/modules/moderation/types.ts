import type { PaginationMeta } from "@/server/api/http";
import type { CommunityUserDTO } from "@/modules/community/types";

/** DTOs for the moderation queue. */

export type ReportStatusValue = "OPEN" | "REVIEWING" | "RESOLVED" | "DISMISSED";

export type ReportTargetPreviewDTO = {
  type: string;
  id: string;
  /** Human-readable excerpt shown in the queue row. */
  label: string;
  /** Where moderators can inspect the content (null when not linkable). */
  href: string | null;
  /** True when the content is hidden/removed by moderation. */
  unavailable?: boolean;
};

export type ReportDTO = {
  id: string;
  targetType: string;
  targetId: string;
  reason: string;
  details: string | null;
  status: ReportStatusValue;
  resolution: string | null;
  assignedTo: CommunityUserDTO | null;
  reporter: CommunityUserDTO | null;
  target: ReportTargetPreviewDTO | null;
  createdAt: Date;
  resolvedAt: Date | null;
};

export type ModerationActionDTO = {
  id: string;
  action: string;
  targetType: string;
  targetId: string;
  reason: string | null;
  notes: string | null;
  moderator: CommunityUserDTO;
  target: ReportTargetPreviewDTO | null;
  createdAt: Date;
};

export type ModerationStatsDTO = {
  open: number;
  reviewing: number;
  resolved: number;
  dismissed: number;
  hiddenContent: number;
};

export type ReportQueueDTO = {
  items: ReportDTO[];
  meta: PaginationMeta;
  stats: ModerationStatsDTO;
};
