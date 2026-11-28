import { describe, expect, it } from "vitest";

import {
  editorNextStep,
  editorQueueStep,
  type EditorGateFacts,
  type EditorNextStepState,
} from "./next-step";

const READY_GATE: EditorGateFacts = {
  compensationApproved: true,
  interpretationRequired: false,
  interpretationAccepted: false,
  interpretationSubmitted: false,
  briefConfirmed: true,
  confirmedBefore: true,
  depositVerified: true,
  ready: true,
  termsSet: true,
};

const gate = (patch: Partial<EditorGateFacts>): EditorGateFacts => ({ ...READY_GATE, ...patch });

const next = (s: Partial<EditorNextStepState>) =>
  editorNextStep({ projectStatus: "open", assignmentStatus: "offered", ...s });

const working = (s: Partial<EditorNextStepState>) =>
  next({ assignmentStatus: "in_progress", gate: READY_GATE, ...s });

describe("editorNextStep: offers", () => {
  it("no assignment: the studio may send an offer; the summary is on Overview", () => {
    expect(next({ assignmentStatus: null })).toMatchObject({
      key: "no_offer",
      by: "studio",
      section: "overview",
    });
  });

  it("an offer on an open project waits for my reply on Overview", () => {
    expect(next({})).toMatchObject({
      key: "reply_offer",
      label: "Reply to the offer",
      by: "you",
      section: "overview",
    });
  });

  it("an offer on a project that is not open: replies are paused", () => {
    for (const projectStatus of ["draft", "assigned"] as const) {
      expect(next({ projectStatus })).toMatchObject({ key: "replies_paused", by: "studio" });
    }
  });

  it("a counteroffer waits on the studio", () => {
    expect(next({ assignmentStatus: "counteroffer_pending" })).toMatchObject({
      key: "counteroffer_pending",
      by: "studio",
      section: "overview",
    });
  });

  it("an accepted offer waits for the studio to confirm one editor", () => {
    expect(next({ assignmentStatus: "accepted" })).toMatchObject({
      key: "awaiting_confirmation",
      by: "studio",
    });
  });

  it("a closed offer has nothing to do", () => {
    for (const assignmentStatus of [
      "declined",
      "withdrawn",
      "not_selected",
      "reassigned",
    ] as const) {
      expect(next({ assignmentStatus, projectStatus: "in_progress" })).toMatchObject({
        key: "offer_closed",
        by: "nobody",
        section: "overview",
      });
    }
  });
});

describe("editorNextStep: project-wide states", () => {
  it("cancelled and on hold win over the assignment", () => {
    expect(working({ projectStatus: "cancelled" })).toMatchObject({
      key: "cancelled",
      by: "nobody",
    });
    expect(next({ projectStatus: "on_hold" })).toMatchObject({ key: "on_hold", by: "studio" });
    expect(working({ projectStatus: "on_hold" })).toMatchObject({ key: "on_hold" });
  });

  it("a waiting pay offer comes first, also on a cancelled project, and opens Pay", () => {
    expect(working({ projectStatus: "revision_requested", openPayOffers: 1 })).toMatchObject({
      key: "answer_pay_offer",
      by: "you",
      section: "pay",
    });
    expect(
      next({ assignmentStatus: "reassigned", projectStatus: "cancelled", openPayOffers: 2 }),
    ).toMatchObject({ key: "answer_pay_offer" });
  });

  it("pay offers never apply without an assignment", () => {
    expect(next({ assignmentStatus: null, openPayOffers: 1 })).toMatchObject({ key: "no_offer" });
  });
});

describe("editorNextStep: start gate (confirmed, not started)", () => {
  const confirmed = (g: Partial<EditorGateFacts>, s: Partial<EditorNextStepState> = {}) =>
    next({ assignmentStatus: "confirmed", projectStatus: "assigned", gate: gate(g), ...s });

  it("interpretation needed: send it (mine), or wait while the studio reviews it", () => {
    expect(
      confirmed({ interpretationRequired: true, briefConfirmed: false, ready: false }),
    ).toMatchObject({ key: "send_interpretation", by: "you", section: "brief" });
    expect(
      confirmed({
        interpretationRequired: true,
        interpretationSubmitted: true,
        briefConfirmed: false,
        ready: false,
      }),
    ).toMatchObject({ key: "interpretation_in_review", by: "studio", section: "brief" });
  });

  it("brief confirmation needed once pay and deadline are set", () => {
    expect(
      confirmed({ briefConfirmed: false, confirmedBefore: false, ready: false }),
    ).toMatchObject({ key: "confirm_brief", label: "Confirm the brief", by: "you" });
    expect(confirmed({ briefConfirmed: false, ready: false })).toMatchObject({
      key: "reconfirm_brief",
      by: "you",
    });
  });

  it("an accepted interpretation lets the brief be confirmed", () => {
    expect(
      confirmed({
        interpretationRequired: true,
        interpretationAccepted: true,
        briefConfirmed: false,
        confirmedBefore: false,
        ready: false,
      }),
    ).toMatchObject({ key: "confirm_brief" });
  });

  it("pay not approved or no deadline: the studio moves first", () => {
    expect(
      confirmed({ briefConfirmed: false, compensationApproved: false, ready: false }),
    ).toMatchObject({ key: "waiting_for_terms", by: "studio" });
    expect(confirmed({ briefConfirmed: false, termsSet: false, ready: false })).toMatchObject({
      key: "waiting_for_terms",
      by: "studio",
    });
  });

  it("start gate not ready: waiting for the client deposit (studio)", () => {
    expect(confirmed({ depositVerified: false, ready: false })).toMatchObject({
      key: "waiting_for_deposit",
      by: "studio",
      section: "brief",
    });
  });

  it("everything done: Start work (mine) on Brief", () => {
    expect(confirmed({})).toMatchObject({ key: "start_work", label: "Start work", by: "you" });
  });

  it("gate says not ready for another reason: check the list (studio)", () => {
    expect(confirmed({ ready: false })).toMatchObject({ key: "check_start", by: "studio" });
  });

  it("without the gate (over the list's read limit, or a failed read): neutral, owner Studio", () => {
    expect(
      next({ assignmentStatus: "confirmed", projectStatus: "assigned", gate: undefined }),
    ).toMatchObject({ key: "check_start", by: "studio", section: "brief" });
    expect(
      next({ assignmentStatus: "confirmed", projectStatus: "assigned", gate: null }),
    ).toMatchObject({ key: "check_start", by: "studio" });
  });
});

describe("editorNextStep: working", () => {
  it("in progress: submit work (mine) on Submissions", () => {
    expect(working({ projectStatus: "in_progress" })).toMatchObject({
      key: "submit_work",
      by: "you",
      section: "submissions",
    });
  });

  it("in progress without a gate still means submit (started work needs no checklist)", () => {
    expect(working({ projectStatus: "in_progress", gate: undefined })).toMatchObject({
      key: "submit_work",
    });
  });

  it("a submission waiting for review: the studio is reviewing", () => {
    expect(working({ projectStatus: "in_review" })).toMatchObject({
      key: "submission_in_review",
      by: "studio",
      section: "submissions",
    });
    expect(working({ projectStatus: "in_progress", pendingSubmission: true })).toMatchObject({
      key: "submission_in_review",
    });
  });

  it("drift after starting: confirm the brief again before continuing", () => {
    expect(
      working({ projectStatus: "in_progress", gate: gate({ briefConfirmed: false }) }),
    ).toMatchObject({ key: "reconfirm_brief", by: "you", section: "brief" });
    expect(
      working({
        projectStatus: "revision_requested",
        gate: gate({ interpretationRequired: true, interpretationAccepted: false }),
      }),
    ).toMatchObject({ key: "send_interpretation" });
  });

  it("a started project never asks for the deposit or Start work again", () => {
    expect(
      working({
        projectStatus: "in_progress",
        gate: gate({ depositVerified: false, ready: false }),
      }),
    ).toMatchObject({ key: "submit_work" });
  });

  it("approved waits for the studio; completed has nothing to do and opens Pay", () => {
    expect(working({ projectStatus: "approved" })).toMatchObject({
      key: "approved",
      by: "studio",
      section: "submissions",
    });
    expect(working({ projectStatus: "completed" })).toMatchObject({
      key: "completed",
      by: "nobody",
      section: "pay",
    });
  });

  it("a working assignment on a project in another status opens the checklist", () => {
    expect(working({ projectStatus: "open" })).toMatchObject({
      key: "check_start",
      by: "studio",
    });
  });
});

describe("editorNextStep: revision requested", () => {
  const rev = (open: EditorNextStepState["openRevision"], s: Partial<EditorNextStepState> = {}) =>
    working({ projectStatus: "revision_requested", openRevision: open, ...s });

  it("requested: acknowledge (mine) on Feedback", () => {
    expect(rev({ status: "requested" })).toMatchObject({
      key: "acknowledge_revision",
      by: "you",
      section: "feedback",
    });
    expect(rev({ status: "requested", gate: "ok" })).toMatchObject({
      key: "acknowledge_revision",
    });
  });

  it("requested but blocked: extra pay or scope approval first (studio)", () => {
    expect(rev({ status: "requested", gate: "needs_extra_pay" })).toMatchObject({
      key: "revision_blocked_pay",
      by: "studio",
    });
    expect(rev({ status: "requested", gate: "waiting_for_scope_approval" })).toMatchObject({
      key: "revision_blocked_scope",
      by: "studio",
    });
  });

  it("blocked for extra pay with the offer already sent: answer the offer", () => {
    expect(
      rev({ status: "requested", gate: "needs_extra_pay" }, { openPayOffers: 1 }),
    ).toMatchObject({ key: "answer_pay_offer", section: "pay" });
  });

  it("gate unknown: open the request to check, never guess", () => {
    expect(rev({ status: "requested", gate: "unknown" })).toMatchObject({
      key: "revision_check",
      section: "feedback",
    });
  });

  it("acknowledged: start the revision; in progress: resubmit on Submissions", () => {
    expect(rev({ status: "acknowledged" })).toMatchObject({
      key: "start_revision",
      by: "you",
      section: "feedback",
    });
    expect(rev({ status: "in_progress" })).toMatchObject({
      key: "submit_revision",
      by: "you",
      section: "submissions",
    });
  });

  it("disputed: the studio is classifying the review", () => {
    expect(rev({ status: "disputed" })).toMatchObject({ key: "revision_disputed", by: "studio" });
  });

  it("no open request: resubmit, unless a submission is already waiting", () => {
    expect(rev(null)).toMatchObject({ key: "submit_revision", by: "you" });
    expect(rev(null, { pendingSubmission: true })).toMatchObject({
      key: "submission_in_review",
    });
    // A resubmitted (closed) status on the open slot behaves like no open request.
    expect(rev({ status: "resubmitted" })).toMatchObject({ key: "submit_revision" });
  });
});

describe("editorNextStep: every step has words and a section", () => {
  it("labels and details are never empty", () => {
    const states: Partial<EditorNextStepState>[] = [
      {},
      { assignmentStatus: null },
      { projectStatus: "cancelled" },
      { assignmentStatus: "accepted" },
      { assignmentStatus: "in_progress", projectStatus: "in_review", gate: READY_GATE },
    ];
    for (const s of states) {
      const r = next(s);
      expect(r.label.length).toBeGreaterThan(0);
      expect(r.detail.length).toBeGreaterThan(0);
    }
  });
});

describe("editorQueueStep: a pay offer never hides other pending work", () => {
  it("is the same step with the pay offer set aside", () => {
    const base = {
      projectStatus: "assigned" as const,
      assignmentStatus: "confirmed" as const,
      gate: gate({ briefConfirmed: false, confirmedBefore: false, ready: false }),
      openPayOffers: 1,
    };
    expect(editorNextStep(base)).toMatchObject({ key: "answer_pay_offer", section: "pay" });
    expect(editorQueueStep(base)).toMatchObject({ key: "confirm_brief", by: "you" });
  });

  it("keeps submit and change-request work visible behind an offer", () => {
    expect(
      editorQueueStep({
        projectStatus: "in_progress",
        assignmentStatus: "in_progress",
        gate: READY_GATE,
        openPayOffers: 2,
      }),
    ).toMatchObject({ key: "submit_work" });
    expect(
      editorQueueStep({
        projectStatus: "revision_requested",
        assignmentStatus: "in_progress",
        gate: READY_GATE,
        openRevision: { status: "requested", gate: "needs_extra_pay" },
        openPayOffers: 1,
      }),
    ).toMatchObject({ key: "revision_blocked_pay", by: "studio" });
  });

  it("equals the next step when no offer waits", () => {
    const s = { projectStatus: "open" as const, assignmentStatus: "offered" as const };
    expect(editorQueueStep(s)).toEqual(editorNextStep(s));
  });
});
