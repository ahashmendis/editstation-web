import { describe, expect, it } from "vitest";

import { isSettleable, showsSubmissionReview, workStarted, workingAssignments } from "./workspace";

describe("workingAssignments", () => {
  it("keeps only confirmed and in-progress assignments", () => {
    const rows = [
      { id: 1, status: "offered" },
      { id: 2, status: "confirmed" },
      { id: 3, status: "in_progress" },
      { id: 4, status: "withdrawn" },
    ];
    expect(workingAssignments(rows).map((r) => r.id)).toEqual([2, 3]);
  });
});

describe("isSettleable", () => {
  const base = {
    hasSettlement: false,
    archived: false,
    workingCount: 1,
    status: "assigned" as const,
    statusBeforeHold: null,
  };
  it("assigned or started with a working editor", () => {
    for (const status of ["assigned", "in_progress", "in_review", "revision_requested"] as const)
      expect(isSettleable({ ...base, status })).toBe(true);
  });
  it("an unpaid-deposit hold is settleable; other holds are not", () => {
    expect(isSettleable({ ...base, status: "on_hold", statusBeforeHold: "assigned" })).toBe(true);
    expect(isSettleable({ ...base, status: "on_hold", statusBeforeHold: "open" })).toBe(false);
  });
  it("not when settled, archived, without an editor, or in other statuses", () => {
    expect(isSettleable({ ...base, hasSettlement: true })).toBe(false);
    expect(isSettleable({ ...base, archived: true })).toBe(false);
    expect(isSettleable({ ...base, workingCount: 0 })).toBe(false);
    expect(isSettleable({ ...base, status: "approved" })).toBe(false);
    expect(isSettleable({ ...base, status: "open" })).toBe(false);
  });
});

describe("workStarted and showsSubmissionReview", () => {
  it("started by status or by an in-progress assignment", () => {
    expect(workStarted("assigned", [])).toBe(false);
    expect(workStarted("assigned", [{ status: "in_progress" }])).toBe(true);
    expect(workStarted("approved", [])).toBe(true);
  });
  it("review panel needs a submission or started work", () => {
    expect(showsSubmissionReview("assigned", 0)).toBe(false);
    expect(showsSubmissionReview("assigned", 1)).toBe(true);
    expect(showsSubmissionReview("in_progress", 0)).toBe(true);
  });
});
