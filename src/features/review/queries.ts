import "server-only";

import { z } from "zod";

import { createClient } from "@/lib/supabase/server";

import { REVIEW_TOKEN, adminLinkSchema, reviewViewSchema, type ReviewView } from "./schemas";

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
    supabase.rpc("admin_list_review_comments", { p_project_id: projectId }),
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
    comments: (comments.data ?? []).map((c) => ({
      id: c.id,
      sessionId: c.session_id,
      submissionId: c.submission_id,
      version: c.version,
      positionMs: c.position_ms,
      fps: c.fps_num && c.fps_den ? { num: c.fps_num, den: c.fps_den } : null,
      body: c.body,
      reviewerLabel: c.reviewer_label,
      createdAt: c.created_at,
    })),
  };
}
