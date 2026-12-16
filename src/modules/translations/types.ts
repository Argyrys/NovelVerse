import type { PaginationMeta } from "@/server/api/http";
import type { TranslationAccess } from "./permissions";
import type { TranslationStats, TranslationStatusValue } from "./workflow";

/** Client-facing DTOs for the translation workspace. */

export type { TranslationStatusValue } from "./workflow";

export type TranslationTypeValue = "MACHINE" | "HUMAN" | "ORIGINAL";

export type GlossaryEntry = { source: string; target: string; note?: string };

export type TranslationListItemDTO = {
  id: string;
  novelId: string;
  novel: { slug: string; title: string; coverUrl: string | null; language: string };
  title: string;
  sourceLanguage: string;
  targetLanguage: string;
  type: TranslationTypeValue;
  status: TranslationStatusValue;
  createdByName: string | null;
  stats: TranslationStats;
  createdAt: Date;
  updatedAt: Date;
};

export type TranslationListResult = { items: TranslationListItemDTO[]; meta: PaginationMeta };

export type TranslationDetailDTO = TranslationListItemDTO & {
  progress: number;
  glossary: { id: string; name: string; entries: GlossaryEntry[] } | null;
  permissions: TranslationAccess;
};

export type TranslationChapterRowDTO = {
  chapterId: string;
  number: number;
  title: string;
  status: string;
  translation: {
    id: string;
    title: string;
    status: TranslationStatusValue;
    wordCount: number;
    updatedAt: Date;
  } | null;
};

export type TranslationReviewDTO = {
  id: string;
  status: TranslationStatusValue;
  comment: string | null;
  score: number | null;
  reviewerName: string;
  createdAt: Date;
};

export type TranslationWorkspaceDTO = {
  translation: {
    id: string;
    novelId: string;
    novelSlug: string;
    novelTitle: string;
    title: string;
    sourceLanguage: string;
    targetLanguage: string;
    type: TranslationTypeValue;
    status: TranslationStatusValue;
    permissions: TranslationAccess;
  };
  chapter: {
    id: string;
    number: number;
    title: string;
    content: string;
    wordCount: number;
  };
  chapterTranslation: {
    id: string;
    title: string;
    content: string;
    wordCount: number;
    status: TranslationStatusValue;
    version: number;
    updatedAt: Date;
  } | null;
  reviews: TranslationReviewDTO[];
  glossary: GlossaryEntry[];
};
