import "server-only";

import { z } from "zod";

import type { Database } from "@/lib/supabase/database.types";
import { createClient } from "@/lib/supabase/server";

import { isCommentStatus, type CommentStatus, type FeedbackItem } from "./moderation";
import {
  REVIEW_TOKEN,
  adminLinkSchema,
  feedbackItemRowSchema,
  reviewViewSchema,
  type ReviewView,
} from "./schemas";

export type ReviewResult =
  { status: "ok"; review: ReviewView } | { status: "invalid" } | { status: "error" };

/**
 * What a reviewer may see for a token (review_get). Any unknown, malformed, expired or revoked
 * token is "invalid" with no detail; the token never reaches a log. Per request, never cached.
 */
export async function getReview(token: string): Promise<ReviewResult> {
  if (!REVIEW_TOKEN.test(token)) return { status: "invalid" };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("review_get", { p_token: token });
  if (error) return error.code === "ES403" ? { status: "invalid" } : { status: "error" };
  const parsed = reviewViewSchema.safeParse(data);
  return parsed.success ? { status: "ok", review: parsed.data } : { status: "error" };
}

export type AdminReviewSession = {
  id: string;
  submissionId: string;
  version: number;
  versionLabel: string | null;
  status: "open" | "closed";
  videoProvider: string;
  videoRef: string;
  reviewDeadline: string | null;
  instructions: string | null;
  durationMs: number | null;
  fps: { num: number; den: number } | null;
  createdAt: string;
  closedAt: string | null;
  commentCount: number;
  links: z.infer<typeof adminLinkSchema>[];
};

export type AdminReviewComment = {
  id: string;
  sessionId: string;
  submissionId: string;
  version: number;
  positionMs: number;
  fps: { num: number; den: number } | null;
  body: string;
  reviewerLabel: string | null;
  createdAt: string;
  /** Phase 3a moderation (admin only). */
  status: CommentStatus;
  editorInstruction: string | null;
  internalNote: string | null;
  revisionRequestId: string | null;
  moderatedAt: string | null;
  resolvedAt: string | null;
};

export type AdminReviewData = {
  sessions: AdminReviewSession[];
  comments: AdminReviewComment[];
  error: boolean;
};

/** Every review of a project (all versions) with links and the original comments. MFA admin only. */
export async function getAdminReviewData(projectId: string): Promise<AdminReviewData> {
  const supabase = await createClient();
  const [sessions, comments] = await Promise.all([
    supabase.rpc("admin_list_review_sessions", { p_project_id: projectId }),
    // Every comment of the project with its moderation state (Phase 3a queue function).
    supabase.rpc("admin_list_review_queue", { p_project_id: projectId }),
  ]);
  if (sessions.error || comments.error) return { sessions: [], comments: [], error: true };
  const links = z.array(adminLinkSchema);
  return {
    error: false,
    sessions: (sessions.data ?? []).map((s) => ({
      id: s.id,
      submissionId: s.submission_id,
      version: s.version,
      versionLabel: s.version_label,
      status: s.status === "closed" ? "closed" : "open",
      videoProvider: s.video_provider,
      videoRef: s.video_ref,
      reviewDeadline: s.review_deadline,
      instructions: s.instructions,
      durationMs: s.duration_ms,
      fps: s.fps_num && s.fps_den ? { num: s.fps_num, den: s.fps_den } : null,
      createdAt: s.created_at,
      closedAt: s.closed_at,
      commentCount: Number(s.comment_count),
      links: links.safeParse(s.links).data ?? [],
    })),
    comments: (comments.data ?? [])
      .map(toAdminComment)
      .sort(
        (a, b) =>
          b.version - a.version ||
          a.positionMs - b.positionMs ||
          a.createdAt.localeCompare(b.createdAt),
      ),
  };
}

type QueueRow = Database["public"]["Functions"]["admin_list_review_queue"]["Returns"][number];

function toAdminComment(c: QueueRow): AdminReviewComment {
  return {
    id: c.id,
    sessionId: c.session_id,
    submissionId: c.submission_id,
    version: c.version,
    positionMs: c.position_ms,
    fps: c.fps_num && c.fps_den ? { num: c.fps_num, den: c.fps_den } : null,
    body: c.body,
    reviewerLabel: c.reviewer_label,
    createdAt: c.created_at,
    status: isCommentStatus(c.status) ? c.status : "awaiting_admin",
    editorInstruction: c.editor_instruction,
    internalNote: c.internal_note,
    revisionRequestId: c.revision_request_id,
    moderatedAt: c.moderated_at,
    resolvedAt: c.resolved_at,
  };
}

export type ReviewQueueItem = AdminReviewComment & { projectId: string; projectTitle: string };

/** The cross-project moderation queue (newest first, at most 1,000). MFA admin only. */
export async function getReviewQueue(filters: {
  status: CommentStatus | null;
  projectId: string | null;
}): Promise<{ items: ReviewQueueItem[]; error: boolean }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_list_review_queue", {
    ...(filters.status ? { p_status: filters.status } : {}),
    ...(filters.projectId ? { p_project_id: filters.projectId } : {}),
  });
  if (error) return { items: [], error: true };
  return {
    error: false,
    items: (data ?? []).map((c) => ({
      ...toAdminComment(c),
      projectId: c.project_id,
      projectTitle: c.project_title,
    })),
  };
}

/**
 * Comments waiting for moderation across projects: the dashboard card. A count-only function
 * (admin_count_review_queue) over the same rows the queue lists, so no comment text is fetched.
 */
export async function countAwaitingModeration(): Promise<number> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_count_review_queue", {
    p_status: "awaiting_admin",
  });
  if (error) throw error;
  return data ?? 0;
}

/**
 * The review items the studio sent to this editor on a project, attached to their own change
 * requests (approved or resolved only). Never the original client text. null when the read failed.
 */
export async function getEditorFeedbackItems(projectId: string): Promise<FeedbackItem[] | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("editor_list_feedback_items", {
    p_project_id: projectId,
  });
  if (error) return null;
  const rows = z.array(feedbackItemRowSchema).safeParse(data ?? []);
  if (!rows.success) return null;
  return rows.data.map((r) => ({
    id: r.id,
    revisionRequestId: r.revision_request_id,
    version: r.version,
    positionMs: r.position_ms,
    instruction: r.editor_instruction,
    status: r.status,
    roundType: r.round_type,
    roundStatus: r.round_status,
  }));
}
