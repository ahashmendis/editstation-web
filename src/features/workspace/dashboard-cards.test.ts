import { describe, expect, it } from "vitest";

import {
  editorDashboardCards,
  editorDashboardCounts,
  editorWorkWaiting,
  type EditorDashboardCounts,
} from "./dashboard-cards";
import type { ProjectListRow } from "./model";
import type { EditorNextStepKey } from "./next-step";

const ZERO: EditorDashboardCounts = {
  offers: 0,
  payOffers: 0,
  briefs: 0,
  toSubmit: 0,
  revisions: 0,
  revisionsWaiting: 0,
  inReview: 0,
  payments: 0,
  unread: 0,
};

const row = (
  id: string,
  key: EditorNextStepKey,
  stage: ProjectListRow["stage"] = "in_progress",
): ProjectListRow & { queueStep: { key: EditorNextStepKey } } => ({
  id,
  title: id,
  stage,
  projectStatus: "in_progress",
  deadline: null,
  deadlineConfirmed: false,
  lastActivity: "",
  action: null,
  latestSubmission: null,
  revisionCount: 0,
  payment: null,
  assignmentId: `a-${id}`,
  assignmentStatus: "in_progress",
  openRevision: null,
  pendingSubmission: false,
  agreed: true,
  projectDeadline: null,
  queueStep: { key },
});

describe("editorDashboardCards", () => {
  it("has one card per queue, each with a button target and words", () => {
    const cards = editorDashboardCards(ZERO);
    expect(cards.map((c) => c.key).sort()).toEqual(Object.keys(ZERO).sort());
    for (const c of cards) {
      expect(c.href.startsWith("/")).toBe(true);
      expect(c.actionLabel.length).toBeGreaterThan(0);
      expect(c.label.length).toBeGreaterThan(0);
    }
  });

  it("puts my waiting work first, then studio-owned items, then empty cards", () => {
    const cards = editorDashboardCards({ ...ZERO, inReview: 2, toSubmit: 1, unread: 3 });
    expect(cards.slice(0, 3).map((c) => c.key)).toEqual(["toSubmit", "unread", "inReview"]);
    expect(cards.slice(3).every((c) => c.count === 0)).toBe(true);
  });

  it("keeps the fixed order inside each group", () => {
    const all = editorDashboardCards({
      offers: 1,
      payOffers: 1,
      briefs: 1,
      toSubmit: 1,
      revisions: 1,
      revisionsWaiting: 1,
      inReview: 1,
      payments: 1,
      unread: 1,
    });
    expect(all.map((c) => c.key)).toEqual([
      "offers",
      "briefs",
      "toSubmit",
      "revisions",
      "payOffers",
      "unread",
      "revisionsWaiting",
      "inReview",
      "payments",
    ]);
  });

  it("links each queue to the list filtered to it", () => {
    const href = Object.fromEntries(editorDashboardCards(ZERO).map((c) => [c.key, c.href]));
    expect(href.offers).toBe("/editor/projects?filter=to_reply");
    expect(href.briefs).toBe("/editor/projects?filter=to_confirm");
    expect(href.toSubmit).toBe("/editor/projects?filter=to_submit");
    expect(href.revisions).toBe("/editor/projects?filter=to_revise");
    expect(href.revisionsWaiting).toBe("/editor/projects?filter=revision_waiting");
    expect(href.inReview).toBe("/editor/projects?filter=in_review");
    expect(href.unread).toBe("/notifications");
  });

  it("counts only my own moves in the heading total", () => {
    expect(
      editorWorkWaiting({ ...ZERO, offers: 2, inReview: 5, payments: 4, revisionsWaiting: 3 }),
    ).toBe(2);
    expect(editorWorkWaiting(ZERO)).toBe(0);
  });
});

describe("editorDashboardCounts", () => {
  it("counts rows by queue step, stage, outstanding pay and unread", () => {
    const counts = editorDashboardCounts({
      rows: [
        row("p1", "reply_offer", "awaiting_acceptance"),
        row("p2", "counteroffer_pending", "awaiting_acceptance"),
        row("p3", "confirm_brief", "confirmed"),
        row("p4", "start_work", "confirmed"),
        row("p5", "waiting_for_deposit", "confirmed"),
        row("p6", "submit_work"),
        row("p7", "submit_revision", "revision_requested"),
        row("p8", "submission_in_review", "in_review"),
        // Change requests split by their gate: mine to act on vs waiting on the studio.
        row("p9", "acknowledge_revision", "revision_requested"),
        row("p10", "start_revision", "revision_requested"),
        row("p11", "revision_check", "revision_requested"),
        row("p12", "revision_blocked_pay", "revision_requested"),
        row("p13", "revision_blocked_scope", "revision_requested"),
        row("p14", "revision_disputed", "revision_requested"),
      ],
      payments: [
        { kind: "assignment", status: "pending_approval", dueDate: null },
        { kind: "assignment", status: "paid", dueDate: null },
      ] as never,
      openPayOffers: 1,
      unread: 4,
    });
    expect(counts).toEqual({
      offers: 1,
      payOffers: 1,
      briefs: 2,
      toSubmit: 2,
      revisions: 3,
      revisionsWaiting: 3,
      inReview: 1,
      payments: 1,
      unread: 4,
    });
  });
});

describe("dashboard counts and list filters agree", () => {
  it("every project queue count equals the rows its list filter shows", async () => {
    const { queryProjectRows } = await import("./model");
    const rows = [
      row("p1", "reply_offer", "awaiting_acceptance"),
      row("p2", "confirm_brief", "confirmed"),
      row("p3", "submit_work"),
      row("p4", "acknowledge_revision", "revision_requested"),
      row("p5", "revision_blocked_pay", "revision_requested"),
    ];
    const counts = editorDashboardCounts({ rows, payments: [], openPayOffers: 0, unread: 0 });
    for (const card of editorDashboardCards(counts)) {
      const filter = new URL(card.href, "http://x").searchParams.get("filter");
      if (!card.href.startsWith("/editor/projects") || !filter) continue;
      const shown = queryProjectRows(rows, {
        filter: filter as never,
        q: "",
        sort: "activity",
      });
      expect(shown.length, card.key).toBe(card.count);
    }
  });
});
