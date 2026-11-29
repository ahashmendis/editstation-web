import type { StatusTone } from "@/components/status-pill";

/**
 * Pure moderation helpers (Phase 3a; no server or browser imports, unit tested). The database is
 * the authority on transitions (admin_moderate_review_comment and the review_comments guard); these
 * only decide which buttons to show and how statuses read.
 */

export const COMMENT_STATUSES = [
  "awaiting_admin",
  "approved_for_editor",
  "rejected",
  "resolved",
  "reopened",
] as const;
export type CommentStatus = (typeof COMMENT_STATUSES)[number];

export const MODERATION_ACTIONS = ["approve", "reject", "reopen", "resolve", "note"] as const;
export type ModerationAction = (typeof MODERATION_ACTIONS)[number];

export function isCommentStatus(value: unknown): value is CommentStatus {
  return typeof value === "string" && (COMMENT_STATUSES as readonly string[]).includes(value);
}

/** Admin wording. */
export const COMMENT_STATUS_LABEL: Record<CommentStatus, string> = {
  awaiting_admin: "Awaiting moderation",
  approved_for_editor: "Approved for editor",
  rejected: "Rejected",
  resolved: "Resolved",
  reopened: "Reopened",
};

export const COMMENT_STATUS_TONE: Record<CommentStatus, StatusTone> = {
  awaiting_admin: "warning",
  approved_for_editor: "success",
  rejected: "danger",
  resolved: "neutral",
  reopened: "warning",
};

/** Editor wording: an editor only ever sees approved or resolved items. */
export function editorItemStatus(status: string): { label: string; tone: StatusTone } {
  return status === "resolved"
    ? { label: "Resolved", tone: "success" }
    : { label: "To do", tone: "warning" };
}

/**
 * Which moderation actions apply to a comment (mirrors the database rules): approve and reject
 * only while not sent with a round (a reopened, sent comment may be approved again as it was),
 * resolve only a sent approved comment, reopen a rejected or resolved one; a note always.
 */
export function availableActions(status: CommentStatus, attached: boolean): ModerationAction[] {
  const actions: ModerationAction[] = [];
  if (
    status === "awaiting_admin" ||
    status === "reopened" ||
    (status === "approved_for_editor" && !attached)
  ) {
    actions.push("approve");
    if (!attached) actions.push("reject");
  }
  if (status === "approved_for_editor" && attached) actions.push("resolve");
  if (status === "rejected" || status === "resolved") actions.push("reopen");
  actions.push("note");
  return actions;
}

/** Approved comments of a version not yet sent: what the admin can tick when requesting changes. */
export function sendableComments<
  T extends { status: string; submissionId: string; revisionRequestId: string | null },
>(comments: readonly T[], submissionId: string): T[] {
  return comments.filter(
    (c) =>
      c.status === "approved_for_editor" &&
      c.submissionId === submissionId &&
      c.revisionRequestId === null,
  );
}

export type FeedbackItem = {
  id: string;
  revisionRequestId: string;
  version: number;
  positionMs: number;
  instruction: string;
  status: string;
  roundType: string;
  roundStatus: string;
};

export type FeedbackRound = {
  revisionRequestId: string;
  roundType: string;
  roundStatus: string;
  version: number;
  items: FeedbackItem[];
};

/**
 * Items grouped by round in the order the database returned them (newest round first), each
 * round's items in time order.
 */
export function groupFeedbackByRound(items: readonly FeedbackItem[]): FeedbackRound[] {
  const rounds = new Map<string, FeedbackRound>();
  for (const item of items) {
    let round = rounds.get(item.revisionRequestId);
    if (!round) {
      round = {
        revisionRequestId: item.revisionRequestId,
        roundType: item.roundType,
        roundStatus: item.roundStatus,
        version: item.version,
        items: [],
      };
      rounds.set(item.revisionRequestId, round);
    }
    round.items.push(item);
  }
  for (const round of rounds.values()) {
    round.items.sort((a, b) => a.positionMs - b.positionMs);
  }
  return [...rounds.values()];
}

/** Status filter of the moderation queue (/admin/reviews?status=). The first option is the default. */
export const QUEUE_FILTERS = [
  { value: "awaiting_admin", label: "Awaiting moderation" },
  { value: "approved_for_editor", label: "Approved" },
  { value: "reopened", label: "Reopened" },
  { value: "rejected", label: "Rejected" },
  { value: "resolved", label: "Resolved" },
  { value: "all", label: "All" },
] as const;
export type QueueFilter = (typeof QUEUE_FILTERS)[number]["value"];

export function parseQueueFilter(value: unknown): QueueFilter {
  const raw = Array.isArray(value) ? value[0] : value;
  return QUEUE_FILTERS.some((f) => f.value === raw) ? (raw as QueueFilter) : "awaiting_admin";
}

/** The status to ask the database for: null for "all". */
export function queueStatus(filter: QueueFilter): CommentStatus | null {
  return filter === "all" ? null : filter;
}
