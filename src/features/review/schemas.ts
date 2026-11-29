import { z } from "zod";

import { MODERATION_ACTIONS } from "./moderation";
import { MAX_POSITION_MS, parseTimecode } from "./timecode";
import { VIDEO_PROVIDERS } from "./video-source";

// Mirrors the database: 43 base64url characters (256-bit token). Anything else is never sent.
export const REVIEW_TOKEN = /^[A-Za-z0-9_-]{43}$/;
export const COMMENT_MAX = 2000;
export const LABEL_MAX = 80;

const optionalText = (max: number, message: string) =>
  z
    .string()
    .trim()
    .max(max, { error: message })
    .transform((v) => (v === "" ? null : v));

// Same character rules as the database (review_add_comment and the table checks): no control,
// zero-width or bidi-override characters; comments may contain newlines (CRLF becomes LF).
export const LABEL_FORBIDDEN =
  /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/;
export const BODY_FORBIDDEN =
  /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/;
const HIDDEN_CHARACTERS = "contains characters that cannot be used (hidden or control characters).";

/** The reviewer's comment form (/review/[token]). */
export const reviewCommentSchema = z.object({
  token: z.string().regex(REVIEW_TOKEN, { error: "This review link is not valid." }),
  positionMs: z.coerce
    .number({ error: "Choose the moment in the video." })
    .int({ error: "Choose the moment in the video." })
    .min(0, { error: "Choose the moment in the video." })
    .max(MAX_POSITION_MS, { error: "Choose the moment in the video." }),
  body: z
    .string()
    .transform((v) => v.replace(/\r\n/g, "\n"))
    .pipe(
      z
        .string()
        .trim()
        .min(1, { error: "Please write a comment." })
        .max(COMMENT_MAX, {
          error: `A comment can be at most ${COMMENT_MAX.toLocaleString("en")} characters.`,
        })
        .refine((v) => !BODY_FORBIDDEN.test(v), { error: `The comment ${HIDDEN_CHARACTERS}` }),
    ),
  reviewerLabel: optionalText(
    LABEL_MAX,
    `Your name can be at most ${LABEL_MAX} characters.`,
  ).refine((v) => v === null || !LABEL_FORBIDDEN.test(v), {
    error: `Your name ${HIDDEN_CHARACTERS}`,
  }),
});

const uuid = z.uuid({ error: "Something went wrong. Please reload the page." });

// Frame rates offered to the admin (num/den). Empty = not known.
export const FRAME_RATES = [
  { value: "24000/1001", label: "23.976" },
  { value: "24/1", label: "24" },
  { value: "25/1", label: "25" },
  { value: "30000/1001", label: "29.97" },
  { value: "30/1", label: "30" },
  { value: "50/1", label: "50" },
  { value: "60000/1001", label: "59.94" },
  { value: "60/1", label: "60" },
] as const;

/** Admin: start a review of one version. The video link is parsed in the action. */
export const createReviewSessionSchema = z.object({
  projectId: uuid,
  submissionId: z.uuid({ error: "Choose the version to review." }),
  provider: z.enum(VIDEO_PROVIDERS, { error: "Choose where the review video is stored." }),
  videoLink: z.string().trim().min(1, { error: "Paste the review video link." }).max(2048),
  versionLabel: optionalText(120, "Use at most 120 characters."),
  instructions: optionalText(2000, "Use at most 2,000 characters."),
  // ISO timestamp from the browser (converted from the local date and time field), or empty.
  reviewDeadline: z
    .string()
    .trim()
    .refine((v) => v === "" || !Number.isNaN(Date.parse(v)), {
      error: "Enter a valid date and time.",
    })
    .transform((v) => (v === "" ? null : new Date(v).toISOString())),
  duration: z
    .string()
    .trim()
    .refine((v) => v === "" || (parseTimecode(v) ?? 0) > 0, {
      error: "Enter the length as minutes:seconds, e.g. 3:25.",
    })
    .transform((v) => (v === "" ? null : parseTimecode(v))),
  frameRate: z
    .string()
    .refine((v) => v === "" || FRAME_RATES.some((r) => r.value === v), {
      error: "Choose a frame rate from the list.",
    })
    .transform((v) => {
      if (v === "") return null;
      const [num, den] = v.split("/").map(Number);
      return { num, den };
    }),
});

export const createReviewLinkSchema = z.object({
  projectId: uuid,
  sessionId: uuid,
  expiresInDays: z.coerce
    .number({ error: "Enter a number of days from 1 to 90." })
    .int({ error: "Enter a number of days from 1 to 90." })
    .min(1, { error: "Enter a number of days from 1 to 90." })
    .max(90, { error: "Enter a number of days from 1 to 90." }),
});

export const revokeReviewLinkSchema = z.object({ projectId: uuid, linkId: uuid });
export const closeReviewSessionSchema = z.object({ projectId: uuid, sessionId: uuid });

// ---------------------------------------------------------------------------
// Shapes returned by the database functions (parsed, never trusted blindly)
// ---------------------------------------------------------------------------

export const reviewCommentRowSchema = z.object({
  id: z.string(),
  position_ms: z.number().int(),
  body: z.string(),
  reviewer_label: z.string().nullable(),
  created_at: z.string(),
});
export type ReviewComment = z.infer<typeof reviewCommentRowSchema>;

/** review_get(token): the only data a reviewer receives. */
export const reviewViewSchema = z.object({
  title: z.string(),
  version_number: z.number().int(),
  version_label: z.string().nullable(),
  video: z.object({ provider: z.string(), ref: z.string() }),
  duration_ms: z.number().int().nullable(),
  fps: z.object({ num: z.number().int(), den: z.number().int() }).nullable(),
  review_deadline: z.string().nullable(),
  instructions: z.string().nullable(),
  accepting_comments: z.boolean(),
  comments: z.array(reviewCommentRowSchema),
});
export type ReviewView = z.infer<typeof reviewViewSchema>;

export const createdLinkSchema = z.object({
  link_id: z.string(),
  token: z.string().regex(REVIEW_TOKEN),
  expires_at: z.string(),
});

export const adminLinkSchema = z.object({
  id: z.string(),
  created_at: z.string(),
  expires_at: z.string(),
  revoked_at: z.string().nullable(),
  view_count: z.number().int(),
  comment_count: z.number().int(),
  last_used_at: z.string().nullable(),
  state: z.enum(["active", "expired", "revoked"]),
});
export type AdminReviewLink = z.infer<typeof adminLinkSchema>;

// ---------------------------------------------------------------------------
// Phase 3a: moderation
// ---------------------------------------------------------------------------

export const INSTRUCTION_MAX = 2000;
export const NOTE_MAX = 2000;

const moderationText = (label: string, max: number) =>
  z
    .string()
    .transform((v) => v.replace(/\r\n/g, "\n"))
    .pipe(
      z
        .string()
        .trim()
        .max(max, { error: `The ${label} can be at most ${max.toLocaleString("en")} characters.` })
        .refine((v) => !BODY_FORBIDDEN.test(v), { error: `The ${label} ${HIDDEN_CHARACTERS}` }),
    );

/**
 * One moderation action on one comment. The instruction is sent only by the approve form (which
 * pre-fills the reviewer's words so the admin confirms or edits them): it may not be empty there,
 * and the database refuses it with any other action. A comment already sent keeps its instruction
 * (that form sends none). The note field is sent only by forms that show it ("" clears it).
 */
export const moderateCommentSchema = z
  .object({
    projectId: uuid,
    commentId: uuid,
    action: z.enum(MODERATION_ACTIONS, { error: "Choose what to do with this comment." }),
    editorInstruction: moderationText("instruction", INSTRUCTION_MAX).optional(),
    internalNote: moderationText("internal note", NOTE_MAX).optional(),
  })
  .superRefine((v, ctx) => {
    if (v.action === "reject" && !v.internalNote)
      ctx.addIssue({
        code: "custom",
        message: "Give the reason for rejecting (only admins see it).",
        path: ["internalNote"],
      });
    if (v.action === "approve" && v.editorInstruction === "")
      ctx.addIssue({
        code: "custom",
        message: "Write the instruction for the editor (confirm or edit the reviewer's words).",
        path: ["editorInstruction"],
      });
    if (v.action !== "approve" && v.editorInstruction !== undefined)
      ctx.addIssue({
        code: "custom",
        message: "An instruction is given only when approving.",
        path: ["editorInstruction"],
      });
    if (v.action === "note" && v.internalNote === undefined)
      ctx.addIssue({ code: "custom", message: "Write the note.", path: ["internalNote"] });
  });

/** Comment ids ticked in the submission review form (at most 200, like the database). */
export const commentIdsSchema = z
  .array(z.uuid({ error: "Something went wrong. Please reload the page." }))
  .max(200, { error: "Send at most 200 comments at a time." });

/** editor_list_feedback_items rows (parsed, never trusted blindly). */
export const feedbackItemRowSchema = z.object({
  id: z.string(),
  revision_request_id: z.string(),
  version: z.number().int(),
  position_ms: z.number().int(),
  editor_instruction: z.string(),
  status: z.string(),
  round_type: z.string(),
  round_status: z.string(),
});
