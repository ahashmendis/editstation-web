import { describe, expect, it } from "vitest";

import {
  availableActions,
  editorItemStatus,
  groupFeedbackByRound,
  isCommentStatus,
  parseQueueFilter,
  queueStatus,
  sendableComments,
  type FeedbackItem,
} from "./moderation";
import { commentIdsSchema, moderateCommentSchema } from "./schemas";

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

describe("availableActions (mirrors admin_moderate_review_comment)", () => {
  it("awaiting: approve, reject, note", () => {
    expect(availableActions("awaiting_admin", false)).toEqual(["approve", "reject", "note"]);
  });
  it("approved, not sent: edit (approve again) or reject; sent: resolve only", () => {
    expect(availableActions("approved_for_editor", false)).toEqual(["approve", "reject", "note"]);
    expect(availableActions("approved_for_editor", true)).toEqual(["resolve", "note"]);
  });
  it("rejected and resolved can be reopened", () => {
    expect(availableActions("rejected", false)).toEqual(["reopen", "note"]);
    expect(availableActions("resolved", true)).toEqual(["reopen", "note"]);
  });
  it("reopened: approve or reject; once sent, approve only", () => {
    expect(availableActions("reopened", false)).toEqual(["approve", "reject", "note"]);
    expect(availableActions("reopened", true)).toEqual(["approve", "note"]);
  });
});

describe("statuses", () => {
  it("recognises only the five database statuses", () => {
    expect(isCommentStatus("approved_for_editor")).toBe(true);
    expect(isCommentStatus("approved")).toBe(false);
    expect(isCommentStatus(undefined)).toBe(false);
  });
  it("editor wording never says rejected or awaiting", () => {
    expect(editorItemStatus("resolved").label).toBe("Resolved");
    expect(editorItemStatus("approved_for_editor").label).toBe("To do");
  });
});

describe("queue filter", () => {
  it("defaults to awaiting moderation and maps all to every status", () => {
    expect(parseQueueFilter(undefined)).toBe("awaiting_admin");
    expect(parseQueueFilter("<script>")).toBe("awaiting_admin");
    expect(parseQueueFilter(["rejected", "x"])).toBe("rejected");
    expect(queueStatus("all")).toBeNull();
    expect(queueStatus("resolved")).toBe("resolved");
  });
});

describe("sendableComments", () => {
  it("keeps approved, unsent comments of the version only", () => {
    const rows = [
      { id: "a", status: "approved_for_editor", submissionId: "v1", revisionRequestId: null },
      { id: "b", status: "approved_for_editor", submissionId: "v1", revisionRequestId: "r" },
      { id: "c", status: "rejected", submissionId: "v1", revisionRequestId: null },
      { id: "d", status: "approved_for_editor", submissionId: "v2", revisionRequestId: null },
    ];
    expect(sendableComments(rows, "v1").map((r) => r.id)).toEqual(["a"]);
  });
});

describe("groupFeedbackByRound", () => {
  const item = (id: string, round: string, ms: number, version = 1): FeedbackItem => ({
    id,
    revisionRequestId: round,
    version,
    positionMs: ms,
    instruction: id,
    status: "approved_for_editor",
    roundType: "client_revision",
    roundStatus: "requested",
  });
  it("keeps the round order and sorts items by time", () => {
    const rounds = groupFeedbackByRound([
      item("x", "r2", 900, 2),
      item("a", "r1", 5000),
      item("b", "r1", 1000),
    ]);
    expect(rounds.map((r) => r.revisionRequestId)).toEqual(["r2", "r1"]);
    expect(rounds[1].items.map((i) => i.id)).toEqual(["b", "a"]);
    expect(rounds[0].version).toBe(2);
  });
  it("returns nothing for no items", () => {
    expect(groupFeedbackByRound([])).toEqual([]);
  });
});

describe("moderateCommentSchema", () => {
  const base = { projectId: uuid(1), commentId: uuid(2) };
  it("approves with an instruction normalised to LF and trimmed", () => {
    const r = moderateCommentSchema.parse({
      ...base,
      action: "approve",
      editorInstruction: "  Cut here\r\nthen fade  ",
    });
    expect(r.editorInstruction).toBe("Cut here\nthen fade");
  });
  it("an approval needs a non-empty instruction; other actions take none", () => {
    expect(
      moderateCommentSchema.safeParse({ ...base, action: "approve", editorInstruction: "  " })
        .success,
    ).toBe(false);
    // A sent comment's approve form sends no instruction (the database keeps the existing one).
    expect(moderateCommentSchema.safeParse({ ...base, action: "approve" }).success).toBe(true);
    expect(
      moderateCommentSchema.safeParse({
        ...base,
        action: "resolve",
        editorInstruction: "x",
      }).success,
    ).toBe(false);
  });
  it("needs a reason to reject", () => {
    expect(moderateCommentSchema.safeParse({ ...base, action: "reject" }).success).toBe(false);
    expect(
      moderateCommentSchema.safeParse({ ...base, action: "reject", internalNote: "Off brief" })
        .success,
    ).toBe(true);
  });
  it("refuses hidden characters and over-long text", () => {
    expect(
      moderateCommentSchema.safeParse({ ...base, action: "approve", editorInstruction: "a\u202eb" })
        .success,
    ).toBe(false);
    expect(
      moderateCommentSchema.safeParse({
        ...base,
        action: "approve",
        editorInstruction: "x".repeat(2001),
      }).success,
    ).toBe(false);
  });
  it("refuses unknown actions; a note may be cleared with empty text", () => {
    expect(moderateCommentSchema.safeParse({ ...base, action: "delete" }).success).toBe(false);
    expect(moderateCommentSchema.safeParse({ ...base, action: "note" }).success).toBe(false);
    expect(
      moderateCommentSchema.safeParse({ ...base, action: "note", internalNote: "" }).success,
    ).toBe(true);
  });
});

describe("commentIdsSchema", () => {
  it("accepts uuids only, at most 200", () => {
    expect(commentIdsSchema.safeParse([uuid(1)]).success).toBe(true);
    expect(commentIdsSchema.safeParse(["nope"]).success).toBe(false);
    expect(commentIdsSchema.safeParse(Array.from({ length: 201 }, (_, i) => uuid(i))).success).toBe(
      false,
    );
  });
});
