"use server";

import { refresh } from "next/cache";

import { userMessageFromDbError } from "@/features/applications/db-errors";
import { validationError, type FormState } from "@/features/authentication/schemas";
import { createClient } from "@/lib/supabase/server";

import { resolvePlayback, type ResolvedPlayback } from "./playback";
import { getReview } from "./queries";
import { COMMENT_MAX, LABEL_MAX, reviewCommentSchema } from "./schemas";

/**
 * A fresh playback URL for the player before its Drive access runs out. The link is checked by the
 * database again (expired or withdrawn links get nothing), so closing a review stops new access.
 */
export async function refreshPlaybackAction(token: string): Promise<ResolvedPlayback | null> {
  const result = await getReview(String(token));
  if (result.status !== "ok") return null;
  return resolvePlayback(result.review.video);
}

/**
 * A reviewer adds a timecoded comment through a review link (no account). The token is the only
 * authority: review_add_comment checks its hash, expiry, revocation, the session, the deadline,
 * the length limits and the per-link rate limit. Only user-safe ES4xx messages are shown, and the
 * typed text is kept on any error. The token is never logged.
 */
export async function addReviewCommentAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const values = {
    body: String(formData.get("body") ?? "").slice(0, COMMENT_MAX + 100),
    reviewerLabel: String(formData.get("reviewerLabel") ?? "").slice(0, LABEL_MAX + 20),
  };
  const parsed = reviewCommentSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return validationError(parsed.error, values);

  const supabase = await createClient();
  const { error } = await supabase.rpc("review_add_comment", {
    p_token: parsed.data.token,
    p_position_ms: parsed.data.positionMs,
    p_body: parsed.data.body,
    p_reviewer_label: parsed.data.reviewerLabel ?? undefined,
  });
  if (error) return { status: "error", message: userMessageFromDbError(error), values };

  refresh();
  // The name is kept for the next comment; the comment text is cleared.
  return {
    status: "success",
    message: "Comment added.",
    values: { reviewerLabel: values.reviewerLabel },
  };
}
