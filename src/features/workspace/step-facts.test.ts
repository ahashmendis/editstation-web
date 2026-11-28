import { describe, expect, it } from "vitest";

import type { GateRow } from "@/features/confirmation/constants";

import type { ProjectListRow } from "./model";
import { editorNextStep } from "./next-step";
import { gateFacts, rowStepState } from "./step-facts";

const GATE: GateRow = {
  compensation_approved: true,
  interpretation_required: false,
  interpretation_accepted: false,
  current_brief_version: 2,
  confirmed_brief_version: null,
  reacknowledgement_required: false,
  deadline_changed: false,
  amount_changed: false,
  deliverables_changed: false,
  brief_confirmed: false,
  client_deposit_verified: false,
  ready: false,
};

const row = (over: Partial<ProjectListRow> = {}): ProjectListRow => ({
  id: "p1",
  title: "Promo",
  stage: "confirmed",
  projectStatus: "assigned",
  deadline: "2099-12-31",
  deadlineConfirmed: false,
  lastActivity: "",
  action: null,
  latestSubmission: null,
  revisionCount: 0,
  payment: null,
  assignmentId: "a1",
  assignmentStatus: "confirmed",
  openRevision: null,
  pendingSubmission: false,
  agreed: true,
  projectDeadline: "2099-12-31",
  ...over,
});

describe("gateFacts", () => {
  it("is null without a gate", () => {
    expect(gateFacts(null, null, { deadline: "2099-12-31", agreed: true })).toBeNull();
    expect(gateFacts(undefined, null, { deadline: null, agreed: true })).toBeNull();
  });

  it("maps the gate as the confirmation panel reads it", () => {
    expect(gateFacts(GATE, "submitted", { deadline: "2099-12-31", agreed: true })).toEqual({
      compensationApproved: true,
      interpretationRequired: false,
      interpretationAccepted: false,
      interpretationSubmitted: true,
      briefConfirmed: false,
      confirmedBefore: false,
      depositVerified: false,
      ready: false,
      termsSet: true,
    });
    expect(
      gateFacts({ ...GATE, confirmed_brief_version: 1 }, null, { deadline: "x", agreed: true }),
    ).toMatchObject({ confirmedBefore: true, interpretationSubmitted: false });
  });

  it("terms are not set without a deadline or an agreed amount", () => {
    expect(gateFacts(GATE, null, { deadline: null, agreed: true })?.termsSet).toBe(false);
    expect(gateFacts(GATE, null, { deadline: "2099-12-31", agreed: false })?.termsSet).toBe(false);
  });
});

describe("rowStepState", () => {
  it("leaves the gate unknown when it was not read", () => {
    expect(rowStepState(row()).gate).toBeUndefined();
    expect(editorNextStep(rowStepState(row())).key).toBe("check_start");
  });

  it("uses the gate read for the row's assignment", () => {
    const gates = new Map([
      ["a1", gateFacts(GATE, null, { deadline: "2099-12-31", agreed: true })],
    ]);
    expect(editorNextStep(rowStepState(row(), { gates })).key).toBe("confirm_brief");
  });

  it("list and project page agree: no agreed pay means the studio moves first on both", () => {
    // The list reads the gate with the row's own facts (project deadline, agreed pay)...
    const r = row({ agreed: false });
    const listGate = gateFacts(GATE, null, { deadline: r.projectDeadline, agreed: r.agreed });
    const listStep = editorNextStep(rowStepState(r, { gates: new Map([["a1", listGate]]) }));
    // ...and the project page reads the same gate with the assignment's agreed amount.
    const pageStep = editorNextStep({
      projectStatus: "assigned",
      assignmentStatus: "confirmed",
      gate: gateFacts(GATE, null, { deadline: "2099-12-31", agreed: false }),
    });
    expect(listStep).toEqual(pageStep);
    expect(listStep).toMatchObject({ key: "waiting_for_terms", by: "studio" });
    // No project deadline (even with a confirmed deadline on the row) is the same on both.
    const noDeadline = row({ projectDeadline: null, deadline: "2099-12-31" });
    const g = gateFacts(GATE, null, {
      deadline: noDeadline.projectDeadline,
      agreed: noDeadline.agreed,
    });
    expect(editorNextStep(rowStepState(noDeadline, { gates: new Map([["a1", g]]) })).key).toBe(
      "waiting_for_terms",
    );
  });

  it("passes the change-request gate only for a request not yet begun (ok when not listed)", () => {
    const rev = row({
      stage: "revision_requested",
      projectStatus: "revision_requested",
      assignmentStatus: "in_progress",
      openRevision: { id: "r1", status: "requested" },
    });
    expect(rowStepState(rev).openRevision).toEqual({ status: "requested", gate: "ok" });
    expect(rowStepState(rev, { revisionGates: { r1: "needs_extra_pay" } }).openRevision).toEqual({
      status: "requested",
      gate: "needs_extra_pay",
    });
    const begun = { ...rev, openRevision: { id: "r1", status: "in_progress" as const } };
    expect(rowStepState(begun).openRevision).toEqual({ status: "in_progress", gate: undefined });
  });

  it("counts waiting pay offers for the row's project only", () => {
    const payOffers = new Map([
      ["p1", 2],
      ["p2", 1],
    ]);
    expect(rowStepState(row(), { payOffers }).openPayOffers).toBe(2);
    expect(rowStepState(row({ id: "p3" }), { payOffers }).openPayOffers).toBe(0);
  });
});
