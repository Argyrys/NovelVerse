"use client";

import { useState } from "react";
import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import {
  Check,
  EyeOff,
  RotateCcw,
  Save,
  Send,
  Undo2,
  Upload,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { formatRelativeTime } from "@/lib/format";
import { languageLabel } from "@/modules/translations/languages";
import type {
  TranslationReviewDTO,
  TranslationStatusValue,
  TranslationWorkspaceDTO,
} from "@/modules/translations/types";
import { TranslationStatusBadge } from "./translation-status-badge";

const EDITABLE_STATUSES: TranslationStatusValue[] = ["DRAFT", "IN_PROGRESS", "REJECTED"];

/**
 * Chapter translation editor: source-side-by-side drafting with the full
 * workflow (save → submit → review → publish) gated by server permissions.
 */
export function TranslationWorkspace({ workspace }: { workspace: TranslationWorkspaceDTO }) {
  const { translation, chapter } = workspace;
  const permissions = translation.permissions;
  const [status, setStatus] = useState<TranslationStatusValue | null>(
    workspace.chapterTranslation?.status ?? null,
  );
  const [hasRow, setHasRow] = useState(!!workspace.chapterTranslation);
  const [title, setTitle] = useState(workspace.chapterTranslation?.title ?? "");
  const [reviews, setReviews] = useState<TranslationReviewDTO[]>(workspace.reviews);
  const [pending, setPending] = useState(false);
  const [showReviewForm, setShowReviewForm] = useState(false);
  const [comment, setComment] = useState("");
  const [score, setScore] = useState("");

  const editor = useEditor({
    extensions: [StarterKit],
    content: workspace.chapterTranslation?.content ?? "",
    immediatelyRender: false,
  });

  const editable =
    permissions.canEdit &&
    (status === null || EDITABLE_STATUSES.includes(status));

  async function handleSave() {
    if (!editor) return;
    setPending(true);
    try {
      const response = await fetch(`/api/translations/${translation.id}/chapters/${chapter.id}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...(title.trim() ? { title: title.trim() } : {}),
          content: editor.getHTML(),
        }),
      });
      const payload = await response.json();
      if (!response.ok || !payload?.success) {
        toast.error(payload?.error?.message ?? "Could not save the translation.");
        return;
      }
      setStatus(payload.data.status as TranslationStatusValue);
      setHasRow(true);
      toast.success("Draft saved.");
    } catch {
      toast.error("Network error.");
    } finally {
      setPending(false);
    }
  }

  async function runAction(
    action: "submit" | "withdraw" | "approve" | "reject" | "publish" | "unpublish" | "reopen",
    extra?: { comment?: string; score?: number },
  ) {
    if (action === "reject" && !extra?.comment) {
      toast.error("A comment is required when rejecting.");
      return;
    }
    setPending(true);
    try {
      const response = await fetch(
        `/api/translations/${translation.id}/chapters/${chapter.id}/action`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action, ...extra }),
        },
      );
      const payload = await response.json();
      if (!response.ok || !payload?.success) {
        toast.error(payload?.error?.message ?? "Could not update the translation.");
        return;
      }
      setStatus(payload.data.chapterTranslation.status as TranslationStatusValue);
      if (payload.data.review) {
        setReviews((current) => [payload.data.review as TranslationReviewDTO, ...current]);
      }
      setShowReviewForm(false);
      setComment("");
      setScore("");
      const messages: Record<string, string> = {
        submit: "Submitted for review.",
        withdraw: "Withdrawn back to draft.",
        approve: "Translation approved.",
        reject: "Translation rejected with feedback.",
        publish: "Chapter translation published.",
        unpublish: "Chapter translation unpublished.",
        reopen: "Reopened for edits.",
      };
      toast.success(messages[action]);
    } catch {
      toast.error("Network error.");
    } finally {
      setPending(false);
    }
  }

  function submitReview(decision: "approve" | "reject") {
    void runAction(decision, {
      comment: comment.trim() || undefined,
      score: score ? Number(score) : undefined,
    });
  }

  return (
    <section className="min-w-0 space-y-4">
      {/* Header: translated title + workflow status */}
      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
              {languageLabel(translation.sourceLanguage)} → {languageLabel(translation.targetLanguage)}
            </span>
            {status ? <TranslationStatusBadge status={status} /> : <TranslationStatusBadge status="DRAFT" />}
          </div>
          <span className="text-xs text-[var(--muted-foreground)]">
            {workspace.chapterTranslation
              ? `v${workspace.chapterTranslation.version} · saved ${formatRelativeTime(workspace.chapterTranslation.updatedAt)}`
              : "Not translated yet"}
          </span>
        </div>

        <div className="mt-3">
          <Label htmlFor="translation-chapter-title">Translated chapter title</Label>
          <Input
            id="translation-chapter-title"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder={chapter.title}
            disabled={!editable}
            className="mt-1.5"
            maxLength={200}
          />
        </div>

        {/* Actions */}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {editable && (
            <>
              <Button size="sm" onClick={handleSave} disabled={pending}>
                <Save className="h-3.5 w-3.5" aria-hidden />
                {pending ? "Saving…" : "Save draft"}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => void runAction("submit")}
                disabled={pending || !hasRow || !editor?.getText().trim()}
                title={!hasRow ? "Save the draft first" : undefined}
              >
                <Send className="h-3.5 w-3.5" aria-hidden /> Submit for review
              </Button>
            </>
          )}

          {permissions.canEdit && status === "IN_REVIEW" && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => void runAction("withdraw")}
              disabled={pending}
            >
              <Undo2 className="h-3.5 w-3.5" aria-hidden /> Withdraw
            </Button>
          )}

          {permissions.canReview && status === "IN_REVIEW" && !showReviewForm && (
            <Button size="sm" onClick={() => setShowReviewForm(true)} disabled={pending}>
              <Check className="h-3.5 w-3.5" aria-hidden /> Review…
            </Button>
          )}

          {permissions.canReview && status === "APPROVED" && (
            <>
              <Button size="sm" onClick={() => void runAction("publish")} disabled={pending}>
                <Upload className="h-3.5 w-3.5" aria-hidden /> Publish
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => void runAction("reopen")}
                disabled={pending}
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden /> Reopen for edits
              </Button>
            </>
          )}

          {permissions.canReview && status === "PUBLISHED" && (
            <>
              <Button
                size="sm"
                variant="outline"
                onClick={() => void runAction("unpublish")}
                disabled={pending}
              >
                <EyeOff className="h-3.5 w-3.5" aria-hidden /> Unpublish
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => void runAction("reopen")}
                disabled={pending}
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden /> Reopen for edits
              </Button>
            </>
          )}

          {permissions.canEdit && !permissions.canReview && (status === "APPROVED" || status === "PUBLISHED") && (
            <span className="text-xs text-[var(--muted-foreground)]">
              {status === "PUBLISHED"
                ? "Published — a reviewer can unpublish or reopen it for edits."
                : "Approved — a reviewer must reopen it before further edits."}
            </span>
          )}

          {status === "REJECTED" && permissions.canEdit && (
            <span className="text-xs text-[var(--destructive)]">
              Rejected — fix the draft and save to return it to review.
            </span>
          )}
        </div>

        {/* Inline review form */}
        {showReviewForm && (
          <div className="mt-4 rounded-md border border-[var(--border)] bg-[var(--background)] p-3 animate-fade-in-up">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium text-foreground">Review this translation</p>
              <button
                type="button"
                onClick={() => setShowReviewForm(false)}
                className="text-[var(--muted-foreground)] hover:text-foreground"
                aria-label="Close review form"
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            </div>
            <div className="mt-2">
              <Label htmlFor="review-comment">Comment {`(required to reject)`}</Label>
              <Textarea
                id="review-comment"
                value={comment}
                onChange={(event) => setComment(event.target.value)}
                placeholder="Feedback for the translator…"
                className="mt-1.5 min-h-20"
                maxLength={2000}
              />
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-sm text-[var(--muted-foreground)]">
                Score
                <select
                  value={score}
                  onChange={(event) => setScore(event.target.value)}
                  className="h-8 rounded-md border border-[var(--border)] bg-[var(--background)] px-2 text-sm text-foreground"
                >
                  <option value="">—</option>
                  {[1, 2, 3, 4, 5].map((value) => (
                    <option key={value} value={value}>
                      {value}/5
                    </option>
                  ))}
                </select>
              </label>
              <Button
                size="sm"
                onClick={() => submitReview("approve")}
                disabled={pending}
              >
                <Check className="h-3.5 w-3.5" aria-hidden /> Approve
              </Button>
              <Button
                size="sm"
                variant="destructive"
                onClick={() => submitReview("reject")}
                disabled={pending || !comment.trim()}
              >
                <X className="h-3.5 w-3.5" aria-hidden /> Reject
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* Editor */}
      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)]">
        <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
            Translation — {languageLabel(translation.targetLanguage)}
          </span>
          <span className="text-xs text-[var(--muted-foreground)]">
            {workspace.chapterTranslation?.wordCount ?? 0} words
          </span>
        </div>
        <div className={editable ? "" : "pointer-events-none opacity-70"}>
          <EditorContent editor={editor} />
        </div>
        {!editable && status !== null && (
          <p className="border-t border-[var(--border)] px-4 py-2 text-xs text-[var(--muted-foreground)]">
            This translation is {status.toLowerCase()} and not editable right now.
          </p>
        )}
      </div>

      {/* Review history */}
      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
          Review history
        </h2>
        {reviews.length === 0 ? (
          <p className="mt-2 text-sm text-[var(--muted-foreground)]">No reviews yet.</p>
        ) : (
          <ul className="mt-3 space-y-3">
            {reviews.map((review) => (
              <li key={review.id} className="flex flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <TranslationStatusBadge status={review.status} />
                  <span className="text-foreground">{review.reviewerName}</span>
                  <span className="text-xs text-[var(--muted-foreground)]">
                    {formatRelativeTime(review.createdAt)}
                    {review.score ? ` · ${review.score}/5` : ""}
                  </span>
                </div>
                {review.comment ? (
                  <p className="text-sm text-[var(--muted-foreground)]">{review.comment}</p>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
