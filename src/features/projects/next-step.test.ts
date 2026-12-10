import { describe, expect, it } from "vitest";

import { PROJECT_STATUSES } from "./constants";
import { nextStep, type NextStepFacts, type StartGate } from "./next-step";
import { PROJECT_SECTIONS } from "./sections";

const base: NextStepFacts = {
  status: "draft",
  archived: false,
  statusBeforeHold: null,
  assignments: [],
  termsAgreed: false,
  hasClientPrice: false,
  milestones: [],
  submissions: [],
  revisions: [],
  openAssetReports: 0,
  gate: null,
};

const facts = (over: Partial<NextStepFacts>): NextStepFacts => ({ ...base, ...over });

const deposit = (
  verificationStatus: "expected" | "received_unverified" | "verified",
  invoiceIssuedAt: string | null = "2026-11-20T10:00:00Z",
) => ({ kind: "deposit" as const, verificationStatus, invoiceIssuedAt });

const funded = {
  termsAgreed: true,
  hasClientPrice: true,
  milestones: [deposit("verified")],
};

describe("nextStep", () => {
  it("returns a labelled step pointing at a real section for every status", () => {
    const sections = PROJECT_SECTIONS.map((s) => s.value) as string[];
    for (const status of PROJECT_STATUSES) {
      const result = nextStep(facts({ status }));
      expect(result.label.length).toBeGreaterThan(0);
      expect(result.detail.length).toBeGreaterThan(0);
      expect(sections).toContain(result.section);
    }
  });

  it("archived wins over every status and points at the overview, where restore lives", () => {
    for (const status of PROJECT_STATUSES) {
      const result = nextStep(facts({ status, archived: true }));
      expect(result).toMatchObject({
        label: "Restore or review the project",
        section: "overview",
        waitingOn: "nobody",
      });
      expect(result.detail).toMatch(/archived/);
    }
  });

  it("cancelled points at the history and mentions settlement", () => {
    const result = nextStep(facts({ status: "cancelled", assignments: [{ status: "accepted" }] }));
    expect(result).toMatchObject({ label: "View project history", section: "activity" });
    expect(result.detail).toMatch(/Pay and billing/);
  });

  it("draft asks for the brief", () => {
    expect(nextStep(facts({ status: "draft" }))).toMatchObject({
      label: "Complete the brief",
      section: "brief",
      waitingOn: "admin",
    });
  });

  describe("on hold", () => {
    it("a manual hold is resumed from the overview", () => {
      expect(nextStep(facts({ status: "on_hold", statusBeforeHold: "open" }))).toMatchObject({
        label: "Resume or cancel the project",
        section: "overview",
      });
    });
    it("a hold whose deposit is now verified is resumed from the overview", () => {
      const result = nextStep(
        facts({
          status: "on_hold",
          statusBeforeHold: "assigned",
          milestones: [deposit("verified")],
        }),
      );
      expect(result).toMatchObject({ label: "Resume the project", section: "overview" });
      expect(result.detail).toMatch(/verified/);
    });
    it("an unpaid-deposit hold goes to billing", () => {
      expect(
        nextStep(
          facts({
            status: "on_hold",
            statusBeforeHold: "assigned",
            milestones: [deposit("expected")],
          }),
        ),
      ).toMatchObject({ label: "Extend the deposit or resume", section: "pay" });
    });
    it("a recorded but unverified deposit on hold asks for verification", () => {
      expect(
        nextStep(
          facts({
            status: "on_hold",
            statusBeforeHold: "assigned",
            milestones: [deposit("received_unverified")],
          }),
        ),
      ).toMatchObject({ label: "Verify the client deposit", section: "pay" });
    });
  });

  describe("open: the offer", () => {
    it("no editor yet: invite", () => {
      expect(nextStep(facts({ status: "open" }))).toMatchObject({
        label: "Invite an editor",
        section: "editor",
        waitingOn: "admin",
      });
    });
    it("closed assignments do not count", () => {
      expect(
        nextStep(
          facts({
            status: "open",
            assignments: [{ status: "declined" }, { status: "reassigned" }],
          }),
        ).label,
      ).toBe("Invite an editor");
    });
    it("awaiting editor acceptance waits on the editor", () => {
      expect(
        nextStep(facts({ status: "open", assignments: [{ status: "offered" }] })),
      ).toMatchObject({ label: "View the offer", section: "editor", waitingOn: "editor" });
    });
    it("a counteroffer needs an answer", () => {
      expect(
        nextStep(facts({ status: "open", assignments: [{ status: "counteroffer_pending" }] }))
          .label,
      ).toBe("Answer the counteroffer");
    });
    it("an accepted offer is confirmed first, before other offers", () => {
      expect(
        nextStep(
          facts({
            status: "open",
            assignments: [
              { status: "offered" },
              { status: "accepted" },
              { status: "counteroffer_pending" },
            ],
          }),
        ),
      ).toMatchObject({ label: "Confirm the editor", section: "editor" });
    });
  });

  describe("assigned: terms and the deposit gate", () => {
    it("terms first", () => {
      expect(nextStep(facts({ status: "assigned" }))).toMatchObject({
        label: "Agree the project terms",
        section: "pay",
      });
    });
    it("no client price: set it before milestones", () => {
      expect(nextStep(facts({ status: "assigned", termsAgreed: true }))).toMatchObject({
        label: "Set the client price",
        section: "overview",
      });
    });
    it("no milestones: create them", () => {
      expect(
        nextStep(facts({ status: "assigned", termsAgreed: true, hasClientPrice: true })).label,
      ).toBe("Create client milestones");
    });
    it("invoice not issued", () => {
      expect(
        nextStep(facts({ ...funded, status: "assigned", milestones: [deposit("expected", null)] }))
          .label,
      ).toBe("Issue the deposit invoice");
    });
    it("issued and unpaid waits on the client", () => {
      expect(
        nextStep(facts({ ...funded, status: "assigned", milestones: [deposit("expected")] })),
      ).toMatchObject({ label: "Record the client deposit", waitingOn: "client" });
    });
    it("awaiting deposit verification", () => {
      expect(
        nextStep(
          facts({ ...funded, status: "assigned", milestones: [deposit("received_unverified")] }),
        ),
      ).toMatchObject({ label: "Verify the client deposit", section: "pay", waitingOn: "admin" });
    });
    it("verified deposit without gate facts: check the confirmation", () => {
      expect(nextStep(facts({ ...funded, status: "assigned" }))).toMatchObject({
        label: "Check the brief confirmation",
        section: "editor",
      });
    });
  });

  describe("assigned: the start gate after a verified deposit", () => {
    const gate: StartGate = {
      ready: false,
      compensationApproved: true,
      briefConfirmed: false,
      interpretationRequired: false,
      interpretationAccepted: false,
      interpretationWaitingReview: false,
      editorActive: true,
      depositVerified: true,
    };
    const at = (g: Partial<StartGate>, over: Partial<NextStepFacts> = {}) =>
      nextStep(facts({ ...funded, status: "assigned", gate: { ...gate, ...g }, ...over }));

    it("brief not confirmed yet waits on the editor", () => {
      expect(at({})).toMatchObject({
        label: "View the brief confirmation",
        section: "editor",
        waitingOn: "editor",
      });
    });
    it("brief confirmed and the gate ready: start work", () => {
      expect(at({ briefConfirmed: true, ready: true })).toMatchObject({
        label: "Start work",
        section: "editor",
        waitingOn: "admin",
      });
    });
    it("confirmed but something else blocks: check the start conditions", () => {
      expect(at({ briefConfirmed: true, ready: false }).label).toBe("Check the start conditions");
    });
    it("an interpretation is required and not sent yet", () => {
      expect(at({ interpretationRequired: true, briefConfirmed: true })).toMatchObject({
        label: "View the brief confirmation",
        waitingOn: "editor",
      });
    });
    it("an interpretation waiting for review comes first, even before the deposit", () => {
      expect(
        at(
          { interpretationRequired: true, interpretationWaitingReview: true },
          { milestones: [deposit("expected")] },
        ),
      ).toMatchObject({
        label: "Review the interpretation",
        section: "editor",
        waitingOn: "admin",
      });
    });
    it("an inactive editor cannot start", () => {
      expect(at({ editorActive: false, briefConfirmed: true }).label).toBe(
        "Reassign or keep the editor",
      );
    });
  });

  it("an open asset report comes first while work is live", () => {
    for (const status of ["assigned", "in_progress", "in_review", "revision_requested"] as const) {
      expect(nextStep(facts({ ...funded, status, openAssetReports: 1 })).label).toBe(
        "Resolve an asset access report",
      );
    }
    expect(nextStep(facts({ status: "completed", openAssetReports: 1 })).label).not.toBe(
      "Resolve an asset access report",
    );
  });

  it("in progress waits on the editor's submission", () => {
    expect(nextStep(facts({ ...funded, status: "in_progress" }))).toMatchObject({
      section: "submissions",
      waitingOn: "editor",
    });
  });

  it("submission waiting review names the newest unreviewed version", () => {
    expect(
      nextStep(
        facts({
          ...funded,
          status: "in_review",
          submissions: [
            { version: 1, outcome: "revision_requested" },
            { version: 2, outcome: null },
          ],
        }),
      ),
    ).toMatchObject({ label: "Review version 2", section: "submissions", waitingOn: "admin" });
  });

  describe("revision open", () => {
    it("waits on the editor", () => {
      expect(
        nextStep(
          facts({ ...funded, status: "revision_requested", revisions: [{ status: "requested" }] }),
        ),
      ).toMatchObject({ label: "View the change request", waitingOn: "editor" });
    });
    it("a disputed request needs classifying", () => {
      expect(
        nextStep(
          facts({
            ...funded,
            status: "revision_requested",
            revisions: [{ status: "approved" }, { status: "disputed" }],
          }),
        ),
      ).toMatchObject({ label: "Classify the disputed request", waitingOn: "admin" });
    });
  });

  describe("approved: ready to complete", () => {
    it("balance invoice first when a balance milestone is not issued", () => {
      expect(
        nextStep(
          facts({
            status: "approved",
            milestones: [
              deposit("verified"),
              { kind: "balance", verificationStatus: "expected", invoiceIssuedAt: null },
            ],
          }),
        ),
      ).toMatchObject({ label: "Issue the balance invoice", section: "pay" });
    });
    it("then complete", () => {
      expect(
        nextStep(facts({ status: "approved", milestones: [deposit("verified")] })),
      ).toMatchObject({ label: "Complete the project", section: "submissions" });
    });
  });

  describe("completed", () => {
    it("an unverified client transfer needs verifying", () => {
      expect(
        nextStep(
          facts({
            status: "completed",
            milestones: [
              deposit("verified"),
              { kind: "balance", verificationStatus: "received_unverified", invoiceIssuedAt: "x" },
            ],
          }),
        ).label,
      ).toBe("Verify a client payment");
    });
    it("an unpaid balance waits on the client", () => {
      expect(
        nextStep(
          facts({
            status: "completed",
            milestones: [
              deposit("verified"),
              { kind: "balance", verificationStatus: "expected", invoiceIssuedAt: "x" },
            ],
          }),
        ),
      ).toMatchObject({ label: "Record the client balance", waitingOn: "client" });
    });
    it("fully paid: nothing pending", () => {
      expect(
        nextStep(facts({ status: "completed", milestones: [deposit("verified")] })),
      ).toMatchObject({ section: "activity", waitingOn: "nobody" });
    });
  });

  it("sends each step to the card that holds its action", () => {
    expect(nextStep(facts({ status: "assigned", termsAgreed: true }))).toMatchObject({
      label: "Set the client price",
      section: "overview",
      anchor: "edit-details",
    });
    expect(nextStep(facts({ status: "assigned" }))).toMatchObject({ anchor: "terms" });
    expect(
      nextStep(facts({ status: "assigned", termsAgreed: true, hasClientPrice: true })),
    ).toMatchObject({ label: "Create client milestones", anchor: "client-billing" });
    expect(nextStep(facts({ status: "open" }))).toMatchObject({ anchor: "editor-access" });
    // Steps without a specific card open their section at the top.
    expect(nextStep(facts({ status: "in_progress" })).anchor).toBeUndefined();
  });
});
