"use client";

import { useState } from "react";
import Link from "next/link";
import { Eye, EyeOff, MessageSquare, Pencil, Reply, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/cn";
import type { CommentDTO, CommentPageDTO } from "@/modules/community/types";
import { ReportButton } from "./report-button";

function initials(name: string) {
  return name
    .split(/\s+/)
    .map((part) => part[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

type Target = { chapterId: string } | { novelId: string };

function endpointFor(target: Target): string {
  return "chapterId" in target
    ? `/api/chapters/${target.chapterId}/comments`
    : `/api/novels/${target.novelId}/comments`;
}

async function postJson(url: string, body: unknown, method = "POST") {
  const response = await fetch(url, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload?.success) {
    throw new Error(payload?.error?.message ?? "Request failed.");
  }
  return payload.data;
}

/**
 * Chapter/novel comment thread: post, reply (one level), edit, delete, report,
 * and inline moderation for moderators. Paginated on top-level comments with
 * replies loaded alongside their parent.
 */
export function CommentThread({
  target,
  initial,
  heading = "Comments",
}: {
  target: Target;
  initial: CommentPageDTO;
  heading?: string;
}) {
  const [roots, setRoots] = useState(initial.items);
  const [meta, setMeta] = useState(initial.meta);
  const [totalCount, setTotalCount] = useState(initial.totalCount);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  const viewerId = initial.viewerId;
  const canReply = initial.canReply;
  const canModerate = initial.canModerate;

  async function postRoot() {
    const body = draft.trim();
    if (!body) return;
    setBusy(true);
    try {
      const created = (await postJson(endpointFor(target), { body })) as CommentDTO;
      setRoots((current) => [...current, { ...created, replies: [] }]);
      setTotalCount((count) => count + 1);
      setMeta((current) => ({ ...current, total: current.total + 1 }));
      setDraft("");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not post.");
    } finally {
      setBusy(false);
    }
  }

  async function loadMore() {
    setLoadingMore(true);
    try {
      const response = await fetch(`${endpointFor(target)}?page=${meta.page + 1}`);
      const payload = await response.json();
      if (response.ok && payload?.success) {
        const data = payload.data as CommentPageDTO;
        setRoots((current) => [...current, ...data.items]);
        setMeta(data.meta);
        setTotalCount(data.totalCount);
      }
    } finally {
      setLoadingMore(false);
    }
  }

  function replaceRoots(mutator: (roots: CommentDTO[]) => CommentDTO[]) {
    setRoots((current) => mutator([...current]));
  }

  function updateReply(rootId: string, mutator: (replies: CommentDTO[]) => CommentDTO[]) {
    replaceRoots((list) =>
      list.map((root) => (root.id === rootId ? { ...root, replies: mutator([...root.replies]) } : root)),
    );
  }

  async function moderate(comment: CommentDTO, action: "HIDE" | "RESTORE" | "DELETE") {
    try {
      await postJson("/api/moderation/actions", {
        targetType: "COMMENT",
        targetId: comment.id,
        action,
        reason: action === "RESTORE" ? undefined : "Moderator action from the comment thread",
      });
      const apply = (list: CommentDTO[]) =>
        list
          .map((row) =>
            row.id === comment.id
              ? action === "RESTORE"
                ? { ...row, status: "VISIBLE" }
                : action === "HIDE"
                  ? { ...row, status: "HIDDEN" }
                  : null
              : row,
          )
          .filter((row): row is CommentDTO => row !== null);

      if (comment.parentId) {
        updateReply(comment.parentId, apply);
      } else {
        replaceRoots(apply);
      }
      toast.success(action === "HIDE" ? "Comment hidden." : action === "RESTORE" ? "Comment restored." : "Comment removed.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Moderation action failed.");
    }
  }

  return (
    <section aria-label={heading} className="space-y-4">
      <div className="flex items-center gap-2">
        <MessageSquare className="h-4 w-4 text-[var(--primary)]" aria-hidden />
        <h2 className="font-display text-lg font-semibold text-foreground">{heading}</h2>
        <span className="text-sm text-[var(--muted-foreground)]">({totalCount})</span>
      </div>

      {canReply ? (
        <div className="space-y-2">
          <Textarea
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="Join the discussion…"
            className="min-h-20"
            maxLength={2000}
          />
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs text-[var(--muted-foreground)]">Markdown-free plain text · be kind</p>
            <Button size="sm" onClick={() => void postRoot()} disabled={busy || !draft.trim()}>
              {busy ? "Posting…" : "Post comment"}
            </Button>
          </div>
        </div>
      ) : (
        <p className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3 text-sm text-[var(--muted-foreground)]">
          <Link href="/login" className="text-[var(--primary)] hover:underline">
            Sign in
          </Link>{" "}
          to join the discussion.
        </p>
      )}

      {roots.length === 0 ? (
        <p className="rounded-lg border border-dashed border-[var(--border)] p-4 text-sm text-[var(--muted-foreground)]">
          No comments yet — start the conversation.
        </p>
      ) : (
        <ul className="space-y-3">
          {roots.map((root) => (
            <li key={root.id}>
              <CommentRow
                comment={root}
                isReply={false}
                canReply={canReply}
                canModerate={canModerate}
                viewerId={viewerId}
                target={target}
                onPosted={(created) => {
                  updateReply(root.id, (replies) => [...replies, created]);
                  setTotalCount((count) => count + 1);
                }}
                onEdited={(updated) => replaceRoots((list) => list.map((row) => (row.id === updated.id ? { ...row, ...updated } : row)))}
                onDeleted={(id) => {
                  replaceRoots((list) => list.filter((row) => row.id !== id));
                  setTotalCount((count) => Math.max(0, count - 1));
                }}
                onModerate={(action) => void moderate(root, action)}
              />
              {root.replies.length > 0 ? (
                <ul className="mt-2 ml-8 space-y-2 border-l border-[var(--border)] pl-4">
                  {root.replies.map((reply) => (
                    <li key={reply.id}>
                      <CommentRow
                        comment={reply}
                        isReply
                        canReply={canReply}
                        canModerate={canModerate}
                        viewerId={viewerId}
                        target={target}
                        onPosted={(created) => {
                          // Replies never nest deeper — they land on the root.
                          updateReply(root.id, (replies) => [...replies, created]);
                          setTotalCount((count) => count + 1);
                        }}
                        onEdited={(updated) =>
                          updateReply(root.id, (replies) =>
                            replies.map((row) => (row.id === updated.id ? { ...row, ...updated } : row)),
                          )
                        }
                        onDeleted={(id) => {
                          updateReply(root.id, (replies) => replies.filter((row) => row.id !== id));
                          setTotalCount((count) => Math.max(0, count - 1));
                        }}
                        onModerate={(action) => void moderate(reply, action)}
                      />
                    </li>
                  ))}
                </ul>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {meta.hasNext ? (
        <div className="flex justify-center">
          <Button variant="outline" size="sm" disabled={loadingMore} onClick={() => void loadMore()}>
            {loadingMore ? "Loading…" : "Load more comments"}
          </Button>
        </div>
      ) : null}
    </section>
  );
}

// ---------------------------------------------------------------------------

function CommentRow({
  comment,
  isReply,
  canReply,
  canModerate,
  viewerId,
  target,
  onPosted,
  onEdited,
  onDeleted,
  onModerate,
}: {
  comment: CommentDTO;
  isReply: boolean;
  canReply: boolean;
  canModerate: boolean;
  viewerId: string | null;
  target: Target;
  onPosted: (comment: CommentDTO) => void;
  onEdited: (comment: CommentDTO) => void;
  onDeleted: (id: string) => void;
  onModerate: (action: "HIDE" | "RESTORE" | "DELETE") => void;
}) {
  const [replying, setReplying] = useState(false);
  const [replyDraft, setReplyDraft] = useState("");
  const [editing, setEditing] = useState(false);
  const [editDraft, setEditDraft] = useState(comment.body);
  const [busy, setBusy] = useState(false);

  const hidden = comment.status === "HIDDEN";
  const removed = comment.status === "REMOVED";

  async function submitReply() {
    const body = replyDraft.trim();
    if (!body) return;
    setBusy(true);
    try {
      // One reply level: replies to replies attach to the same root.
      const parentId = isReply ? comment.parentId ?? comment.id : comment.id;
      const created = (await postJson(endpointFor(target), { body, parentId })) as CommentDTO;
      onPosted({ ...created, replies: [] });
      setReplyDraft("");
      setReplying(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not reply.");
    } finally {
      setBusy(false);
    }
  }

  async function submitEdit() {
    const body = editDraft.trim();
    if (!body) return;
    setBusy(true);
    try {
      const updated = (await postJson(`/api/comments/${comment.id}`, { body }, "PATCH")) as CommentDTO;
      onEdited(updated);
      setEditing(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save.");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!window.confirm("Delete this comment?")) return;
    setBusy(true);
    try {
      await postJson(`/api/comments/${comment.id}`, undefined, "DELETE");
      onDeleted(comment.id);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not delete.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className={cn(
        "rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3",
        (hidden || removed) && "opacity-70",
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Avatar className="h-7 w-7">
            {comment.user.image ? <AvatarImage src={comment.user.image} alt="" /> : null}
            <AvatarFallback>{initials(comment.user.name)}</AvatarFallback>
          </Avatar>
          <div>
            <p className="text-sm font-medium text-foreground">
              {comment.user.username ? `@${comment.user.username}` : comment.user.name}
              {comment.isOwn ? (
                <Badge variant="outline" className="ml-2 align-middle">
                  You
                </Badge>
              ) : null}
            </p>
            <p className="text-xs text-[var(--muted-foreground)]">
              {new Date(comment.createdAt).toLocaleString()}
              {comment.updatedAt !== comment.createdAt ? " · edited" : ""}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1 text-[var(--muted-foreground)]">
          {hidden ? (
            <Badge variant="destructive">Hidden</Badge>
          ) : removed ? (
            <Badge variant="destructive">Removed</Badge>
          ) : null}
          {!comment.isOwn && viewerId && !canModerate && !removed ? (
            <ReportButton
              targetType="COMMENT"
              targetId={comment.id}
              className="rounded p-1 transition-colors hover:text-[var(--secondary)]"
            />
          ) : null}
        </div>
      </div>

      {!editing ? (
        <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-foreground">{comment.body}</p>
      ) : (
        <div className="mt-2 space-y-2">
          <Textarea
            value={editDraft}
            onChange={(event) => setEditDraft(event.target.value)}
            className="min-h-16 text-sm"
            maxLength={2000}
          />
          <div className="flex gap-2">
            <Button size="sm" onClick={() => void submitEdit()} disabled={busy}>
              {busy ? "Saving…" : "Save"}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </div>
        </div>
      )}

      {!editing && !removed ? (
        <div className="mt-2 flex flex-wrap items-center gap-3 text-xs">
          {canReply && !isReply ? (
            <button
              type="button"
              onClick={() => setReplying((value) => !value)}
              className="flex items-center gap-1 transition-colors hover:text-[var(--primary)]"
            >
              <Reply className="h-3.5 w-3.5" aria-hidden /> Reply
            </button>
          ) : null}
          {comment.isOwn ? (
            <>
              <button
                type="button"
                onClick={() => {
                  setEditDraft(comment.body);
                  setEditing(true);
                }}
                className="flex items-center gap-1 transition-colors hover:text-[var(--primary)]"
              >
                <Pencil className="h-3.5 w-3.5" aria-hidden /> Edit
              </button>
              <button
                type="button"
                onClick={() => void remove()}
                disabled={busy}
                className="flex items-center gap-1 transition-colors hover:text-destructive"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden /> Delete
              </button>
            </>
          ) : null}
          {canModerate ? (
            <>
              <button
                type="button"
                onClick={() => onModerate(hidden ? "RESTORE" : "HIDE")}
                className="flex items-center gap-1 transition-colors hover:text-[var(--secondary)]"
              >
                {hidden ? <Eye className="h-3.5 w-3.5" aria-hidden /> : <EyeOff className="h-3.5 w-3.5" aria-hidden />}
                {hidden ? "Restore" : "Hide"}
              </button>
              {!removed ? (
                <button
                  type="button"
                  onClick={() => onModerate("DELETE")}
                  className="flex items-center gap-1 transition-colors hover:text-destructive"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden /> Remove
                </button>
              ) : null}
            </>
          ) : null}
        </div>
      ) : null}

      {replying ? (
        <div className="mt-2 space-y-2 border-l-2 border-[var(--primary)] pl-3">
          <Textarea
            value={replyDraft}
            onChange={(event) => setReplyDraft(event.target.value)}
            placeholder="Write a reply…"
            className="min-h-16 text-sm"
            maxLength={2000}
            autoFocus
          />
          <div className="flex gap-2">
            <Button size="sm" onClick={() => void submitReply()} disabled={busy || !replyDraft.trim()}>
              {busy ? "Posting…" : "Reply"}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setReplying(false)}>
              Cancel
            </Button>
          </div>
          {isReply ? (
            <p className="text-xs text-[var(--muted-foreground)]">Replies stay on the same thread level.</p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
