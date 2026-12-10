"use server";

import { refresh, revalidatePath } from "next/cache";
import { headers } from "next/headers";

import { userMessageFromDbError } from "@/features/applications/db-errors";
import { validationError, type FormState } from "@/features/authentication/schemas";
import { requireAdmin } from "@/lib/auth/access";
import { siteUrl } from "@/lib/seo/site";
import { createClient } from "@/lib/supabase/server";

import {
  closeReviewSessionSchema,
  moderateCommentSchema,
  createReviewLinkSchema,
  createReviewSessionSchema,
  createdLinkSchema,
  revokeReviewLinkSchema,
} from "./schemas";
import { getDriveFileInfo } from "./drive-info";
import { parseVideoInput } from "./video-source";

type Failure = { code: string; message: string };

/** Result of creating a link: the full review URL is returned once and never stored. */
export type ReviewLinkFormState = FormState & { url?: string; expiresAt?: string };

/**
 * Origin for shared review links: the configured canonical site (SITE_URL) when set, otherwise
 * the admin's own request origin (localhost, previews, the Vercel alias before the domain exists).
 */
async function reviewOrigin(): Promise<string> {
  if (process.env.SITE_URL?.trim()) return siteUrl();
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto =
    h.get("x-forwarded-proto") ??
    (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https");
  return `${proto}://${host}`;
}

function failed(error: Failure, values?: FormState["values"]): FormState {
  return { status: "error", message: userMessageFromDbError(error), values };
}

function done(message: string, projectId: string): FormState {
  revalidatePath(`/admin/projects/${projectId}`);
  refresh();
  return { status: "success", message };
}

/** The first client link made together with a new review lasts this long (the default). */
const FIRST_LINK_DAYS = 14;

/**
 * Starts a review of one version. The Drive link is parsed here; only the file id is stored. For
 * Drive the file is checked first (readable, a video) and its length is read when none was typed;
 * then the first client link is created in the same step and its address is returned once.
 */
export async function createReviewSessionAction(
  _prev: ReviewLinkFormState,
  formData: FormData,
): Promise<ReviewLinkFormState> {
  await requireAdmin();
  const field = (name: string, max: number) => String(formData.get(name) ?? "").slice(0, max);
  const values = {
    submissionId: field("submissionId", 64),
    provider: field("provider", 16),
    videoLink: field("videoLink", 2100),
    versionLabel: field("versionLabel", 200),
    instructions: field("instructions", 2100),
    reviewDeadlineLocal: field("reviewDeadlineLocal", 40),
    duration: field("duration", 20),
    frameRate: field("frameRate", 20),
  };
  const parsed = createReviewSessionSchema.safeParse({
    projectId: formData.get("projectId") ?? "",
    submissionId: formData.get("submissionId") ?? "",
    provider: formData.get("provider") ?? "",
    videoLink: formData.get("videoLink") ?? "",
    versionLabel: formData.get("versionLabel") ?? "",
    instructions: formData.get("instructions") ?? "",
    reviewDeadline: formData.get("reviewDeadline") ?? "",
    duration: formData.get("duration") ?? "",
    frameRate: formData.get("frameRate") ?? "",
  });
  if (!parsed.success) return validationError(parsed.error, values);
  const video = parseVideoInput(parsed.data.provider, parsed.data.videoLink);
  if (!video.ok) {
    return {
      status: "error",
      message: "Please fix the highlighted fields.",
      fieldErrors: { videoLink: [video.message] },
      values,
    };
  }

  let durationMs = parsed.data.duration;
  if (parsed.data.provider === "gdrive") {
    const info = await getDriveFileInfo(video.ref);
    if (info.status === "unreadable" || info.status === "not_video") {
      return {
        status: "error",
        message: "Please fix the highlighted fields.",
        fieldErrors: {
          videoLink: [
            info.status === "not_video"
              ? "That file is not a video. Paste the link to the review video."
              : "We couldn't open this file. Check that it is a video shared with Anyone with the link.",
          ],
        },
        values,
      };
    }
    if (info.status === "video" && durationMs === null) durationMs = info.durationMs;
  }

  const supabase = await createClient();
  const { data: sessionId, error } = await supabase.rpc("admin_create_review_session", {
    p_submission_id: parsed.data.submissionId,
    p_video_provider: parsed.data.provider,
    p_video_ref: video.ref,
    p_version_label: parsed.data.versionLabel ?? undefined,
    p_instructions: parsed.data.instructions ?? undefined,
    p_review_deadline: parsed.data.reviewDeadline ?? undefined,
    p_duration_ms: durationMs ?? undefined,
    p_fps_num: parsed.data.frameRate?.num,
    p_fps_den: parsed.data.frameRate?.den,
  });
  if (error) return failed(error, values);

  // The first link, so the admin can copy it straight away. If this step fails the review still
  // exists and a link can be made from the review page.
  const { data: linkData, error: linkError } = await supabase.rpc("admin_create_review_link", {
    p_session_id: sessionId,
    p_expires_in_days: FIRST_LINK_DAYS,
  });
  const link = linkError ? null : createdLinkSchema.safeParse(linkData);
  if (!link?.success) {
    return done("Review started. Create a link to share it.", parsed.data.projectId);
  }
  revalidatePath(`/admin/projects/${parsed.data.projectId}`);
  refresh();
  return {
    status: "success",
    message: "Review started. Copy the link now: it is shown only once.",
    url: `${await reviewOrigin()}/review/${link.data.token}`,
    expiresAt: link.data.expires_at,
  };
}

export async function closeReviewSessionAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireAdmin();
  const parsed = closeReviewSessionSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return validationError(parsed.error);
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_close_review_session", {
    p_session_id: parsed.data.sessionId,
  });
  if (error) return failed(error);
  return done(
    "Review closed. Its links still open the video but take no more comments.",
    parsed.data.projectId,
  );
}

/** Creates a link and returns its full URL once (only the token's hash is stored). */
export async function createReviewLinkAction(
  _prev: ReviewLinkFormState,
  formData: FormData,
): Promise<ReviewLinkFormState> {
  await requireAdmin();
  const values = { expiresInDays: String(formData.get("expiresInDays") ?? "").slice(0, 10) };
  const parsed = createReviewLinkSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return validationError(parsed.error, values);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_create_review_link", {
    p_session_id: parsed.data.sessionId,
    p_expires_in_days: parsed.data.expiresInDays,
  });
  if (error) return failed(error, values);
  const link = createdLinkSchema.safeParse(data);
  if (!link.success) {
    return { status: "error", message: "Something went wrong. Please try again.", values };
  }
  revalidatePath(`/admin/projects/${parsed.data.projectId}`);
  refresh();
  return {
    status: "success",
    message: "Link created. Copy it now: it is shown only once.",
    url: `${await reviewOrigin()}/review/${link.data.token}`,
    expiresAt: link.data.expires_at,
  };
}

export async function revokeReviewLinkAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireAdmin();
  const parsed = revokeReviewLinkSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return validationError(parsed.error);
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_revoke_review_link", {
    p_link_id: parsed.data.linkId,
  });
  if (error) return failed(error);
  return done("Link revoked. It stops working at once.", parsed.data.projectId);
}

const MODERATION_DONE: Record<string, string> = {
  approve: "Approved. Tick it when you request changes on this version to send it to the editor.",
  reject: "Rejected. It will never reach the editor.",
  reopen: "Reopened. Approve or reject it again.",
  resolve: "Marked resolved.",
  note: "Note saved.",
};

/** One moderation action (approve, reject, reopen, resolve, note) on one review comment. */
export async function moderateReviewCommentAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireAdmin();
  const field = (name: string) => {
    const v = formData.get(name);
    return typeof v === "string" ? v.slice(0, 2100) : undefined;
  };
  const values: Record<string, string> = {};
  for (const name of ["editorInstruction", "internalNote"]) {
    const v = field(name);
    if (v !== undefined) values[name] = v;
  }
  const parsed = moderateCommentSchema.safeParse({
    projectId: field("projectId") ?? "",
    commentId: field("commentId") ?? "",
    action: field("action") ?? "",
    editorInstruction: field("editorInstruction"),
    internalNote: field("internalNote"),
  });
  if (!parsed.success) return validationError(parsed.error, values);
  const v = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_moderate_review_comment", {
    p_comment_id: v.commentId,
    p_action: v.action,
    // Only the approve form sends an instruction (never empty there; Zod checked it).
    ...(v.editorInstruction ? { p_editor_instruction: v.editorInstruction } : {}),
    // A shown note field is always sent: "" clears the note.
    ...(v.internalNote !== undefined ? { p_internal_note: v.internalNote } : {}),
  });
  if (error) return failed(error, values);
  revalidatePath("/admin/reviews");
  revalidatePath("/admin");
  return done(MODERATION_DONE[v.action] ?? "Saved.", v.projectId);
}
