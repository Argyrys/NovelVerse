import type { PaginationMeta } from "@/server/api/http";

/** DTOs shared by the review/comment surfaces (RSC-serializable). */

export type CommunityUserDTO = {
  id: string;
  name: string;
  image: string | null;
  username: string | null;
};

export type ReviewDTO = {
  id: string;
  novelId: string;
  rating: number;
  title: string | null;
  body: string | null;
  status: string;
  createdAt: Date;
  user: CommunityUserDTO;
  isOwn: boolean;
};

export type CommentDTO = {
  id: string;
  body: string;
  status: string;
  parentId: string | null;
  createdAt: Date;
  updatedAt: Date;
  user: CommunityUserDTO;
  isOwn: boolean;
  replies: CommentDTO[];
};

export type CommentPageDTO = {
  items: CommentDTO[];
  meta: PaginationMeta;
  /** All visible comments on the target, replies included (header count). */
  totalCount: number;
  viewerId: string | null;
  canReply: boolean;
  canModerate: boolean;
};

export type ReviewSummaryDTO = {
  avg: number;
  count: number;
};
