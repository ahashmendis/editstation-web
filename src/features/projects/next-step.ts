import type { AssignmentStatus } from "@/features/access/constants";
import type { ClientMilestoneKind, ClientVerificationStatus } from "@/features/billing/constants";
import type { RevisionStatus, SubmissionOutcome } from "@/features/submissions/constants";

import type { ProjectStatus } from "./constants";
import type { ProjectSection } from "./sections";

/**
 * The facts the next step is derived from. Everything comes from the real rows (project,
 * assignments, client milestones, terms, submissions, change requests); nothing is stored.
 */
export type NextStepFacts = {
  status: ProjectStatus;
  archived: boolean;
  statusBeforeHold: ProjectStatus | null;
  assignments: readonly { status: AssignmentStatus }[];
  termsAgreed: boolean;
  hasClientPrice: boolean;
  /** Current (not replaced) client milestones. */
  milestones: readonly {
    kind: ClientMilestoneKind;
    verificationStatus: ClientVerificationStatus;
    invoiceIssuedAt: string | null;
  }[];
  submissions: readonly { version: number; outcome: SubmissionOutcome | null }[];
  revisions: readonly { status: RevisionStatus }[];
  /** Unresolved "I cannot open this asset" reports from editors. */
  openAssetReports: number;
  /**
   * The start gate of the confirmed editor's assignment (public.get_assignment_gate, the same
   * check the start functions use), plus whether an interpretation waits for the admin's review.
   * Null when no editor is confirmed or the project is not at the start stage.
   */
  gate: StartGate | null;
};

export type StartGate = {
  /** Everything is met: work can start now (the editor, or the admin on their behalf). */
  ready: boolean;
  compensationApproved: boolean;
  /** The editor confirmed the current brief version, deadline and pay (no drift since). */
  briefConfirmed: boolean;
  interpretationRequired: boolean;
  interpretationAccepted: boolean;
  /** An interpretation was submitted and waits for the admin to accept or ask for changes. */
  interpretationWaitingReview: boolean;
  editorActive: boolean;
  depositVerified: boolean;
};

/** Who the project is waiting on. `admin` means the button is the admin's own task. */
export type WaitingOn = "admin" | "editor" | "client" | "nobody";

export type NextStep = {
  /** Button text: one short imperative. */
  label: string;
  /** The workspace section that holds the action (the button opens it). */
  section: ProjectSection;
  /** One sentence saying why. */
  detail: string;
  waitingOn: WaitingOn;
  /** The card on that section the button jumps to (an element id there); omitted for the page top. */
  anchor?: string;
};

export const WAITING_ON_LABEL: Record<WaitingOn, string> = {
  admin: "Your move",
  editor: "Waiting on the editor",
  client: "Waiting on the client",
  nobody: "Nothing pending",
};

/**
 * Which card a step's button jumps to on its section (element ids on those pages). Keyed by the
 * button text, which is unique per action; steps not listed open the section at its top.
 */
const ANCHOR_BY_LABEL: Record<string, string> = {
  "Set the client price": "edit-details",
  "Agree the project terms": "terms",
  "Create client milestones": "client-billing",
  "Issue the deposit invoice": "client-billing",
  "Record the client deposit": "client-billing",
  "Verify the client deposit": "client-billing",
  "Extend the deposit or resume": "client-billing",
  "Issue the balance invoice": "client-billing",
  "Verify a client payment": "client-billing",
  "Record the client balance": "client-billing",
  "Invite an editor": "editor-access",
  "Confirm the editor": "editor-access",
  "Answer the counteroffer": "editor-access",
  "View the offer": "editor-access",
  "Review the interpretation": "start-checklist",
  "View the brief confirmation": "start-checklist",
  "Check the brief confirmation": "start-checklist",
  "Start work": "start-checklist",
  "Check the start conditions": "start-checklist",
};

const step = (
  label: string,
  section: ProjectSection,
  detail: string,
  waitingOn: WaitingOn = "admin",
): NextStep => {
  const anchor = ANCHOR_BY_LABEL[label];
  return anchor
    ? { label, section, detail, waitingOn, anchor }
    : { label, section, detail, waitingOn };
};

const ACTIVE_WORK: readonly ProjectStatus[] = [
  "assigned",
  "in_progress",
  "in_review",
  "revision_requested",
];

/** After a verified deposit: what still stands between the confirmed editor and the start. */
function startStep(gate: StartGate | null): NextStep {
  if (!gate) {
    return step(
      "Check the brief confirmation",
      "editor",
      "Deposit verified. Check the editor's brief confirmation and the start conditions.",
    );
  }
  if (!gate.editorActive) {
    return step(
      "Reassign or keep the editor",
      "editor",
      "The confirmed editor's account is no longer active, so work cannot start. Reassign the project or wait.",
    );
  }
  if (gate.interpretationRequired && !gate.interpretationAccepted) {
    return step(
      "View the brief confirmation",
      "editor",
      "Waiting for the editor to send an interpretation of the brief.",
      "editor",
    );
  }
  if (!gate.briefConfirmed) {
    return step(
      "View the brief confirmation",
      "editor",
      "Deposit verified. Waiting for the editor to confirm the current brief, deadline and pay.",
      "editor",
    );
  }
  if (gate.ready) {
    return step(
      "Start work",
      "editor",
      "Pay agreed, brief confirmed and deposit verified. Start work for the editor, or let them start it.",
    );
  }
  return step(
    "Check the start conditions",
    "editor",
    "Something still blocks the start. The checklist on the Editor page shows what is missing.",
  );
}

/**
 * The one obvious next step for an admin on a project (UX-1). Pure: it only reads the facts and
 * never decides anything the database decides; the button opens the section holding the action.
 */
export function nextStep(f: NextStepFacts): NextStep {
  if (f.archived) {
    return step(
      "Restore or review the project",
      "overview",
      "This project is archived and read-only. Restore it from the status card to make changes.",
      "nobody",
    );
  }

  const deposit = f.milestones.find((m) => m.kind === "deposit") ?? null;
  const unverifiedPayment = f.milestones.some(
    (m) => m.verificationStatus === "received_unverified",
  );

  switch (f.status) {
    case "cancelled":
      return step(
        "View project history",
        "activity",
        "This project is cancelled. Any cancellation settlement or refund is under Pay and billing.",
        "nobody",
      );

    case "on_hold":
      if (f.statusBeforeHold === "assigned") {
        if (deposit?.verificationStatus === "received_unverified") {
          return step(
            "Verify the client deposit",
            "pay",
            "On hold for the unpaid deposit; the transfer is recorded but not verified. Verify it, then resume the project.",
          );
        }
        if (deposit?.verificationStatus === "verified") {
          return step(
            "Resume the project",
            "overview",
            "The client deposit is verified, but the project is still on hold. Resume it from the status card so work can start.",
          );
        }
        return step(
          "Extend the deposit or resume",
          "pay",
          "On hold because the client deposit is unpaid. Extend the due date in Client billing, resume or cancel.",
        );
      }
      return step(
        "Resume or cancel the project",
        "overview",
        "This project is on hold. Resume it from the status card when it can continue.",
      );

    case "draft":
      return step(
        "Complete the brief",
        "brief",
        "Finish the brief, then open the project from the overview so editors can be invited.",
      );

    case "open": {
      const has = (s: AssignmentStatus) => f.assignments.some((a) => a.status === s);
      if (has("accepted")) {
        return step(
          "Confirm the editor",
          "editor",
          "An editor accepted the offer. Confirm them to assign the project.",
        );
      }
      if (has("counteroffer_pending")) {
        return step(
          "Answer the counteroffer",
          "editor",
          "An editor proposed a different amount. Accept it, send a new amount or decline.",
        );
      }
      if (has("offered")) {
        return step(
          "View the offer",
          "editor",
          "Waiting for the editor to accept, decline or counter the offer.",
          "editor",
        );
      }
      return step(
        "Invite an editor",
        "editor",
        "Invite active editors or publish an open opportunity, then make an offer.",
      );
    }

    default:
      break;
  }

  if (ACTIVE_WORK.includes(f.status) && f.openAssetReports > 0) {
    return step(
      "Resolve an asset access report",
      "editor",
      "An editor reported an asset they cannot open. Check it with the client and resolve the report.",
    );
  }

  switch (f.status) {
    case "assigned":
      if (f.gate?.interpretationWaitingReview && !f.gate.interpretationAccepted) {
        return step(
          "Review the interpretation",
          "editor",
          "The editor sent their interpretation of the brief. Accept it or ask for changes.",
        );
      }
      if (!f.termsAgreed) {
        return step(
          "Agree the project terms",
          "pay",
          "Agree the revision, billing and cancellation terms before work starts.",
        );
      }
      if (!deposit) {
        if (!f.hasClientPrice) {
          return step(
            "Set the client price",
            "overview",
            "Client billing needs a client price. Add it under Edit details, then create the milestones.",
          );
        }
        return step(
          "Create client milestones",
          "pay",
          "Work cannot start until the client deposit is verified. Create the deposit and balance milestones.",
        );
      }
      if (deposit.verificationStatus === "received_unverified") {
        return step(
          "Verify the client deposit",
          "pay",
          "The deposit transfer is recorded but not verified yet. Verifying it releases the work.",
        );
      }
      if (deposit.verificationStatus === "expected") {
        if (deposit.invoiceIssuedAt === null) {
          return step(
            "Issue the deposit invoice",
            "pay",
            "Mark the deposit invoice issued so the due date starts counting.",
          );
        }
        return step(
          "Record the client deposit",
          "pay",
          "Waiting for the client deposit. Record the transfer when it arrives.",
          "client",
        );
      }
      return startStep(f.gate);

    case "in_progress":
      return step(
        "View submissions",
        "submissions",
        "Work is in progress. Waiting for the editor's submission.",
        "editor",
      );

    case "in_review": {
      const pending = [...f.submissions]
        .sort((a, b) => b.version - a.version)
        .find((s) => s.outcome === null);
      return step(
        pending ? `Review version ${pending.version}` : "Review the submission",
        "submissions",
        "A submission is waiting for your review against the brief.",
      );
    }

    case "revision_requested":
      if (f.revisions.some((r) => r.status === "disputed")) {
        return step(
          "Classify the disputed request",
          "submissions",
          "A change request needs discussion. Classify it so the editor knows what to do.",
        );
      }
      return step(
        "View the change request",
        "submissions",
        "A revision is open. Waiting for the editor's revised version.",
        "editor",
      );

    case "approved": {
      const balance = f.milestones.find((m) => m.kind === "balance");
      if (balance && balance.invoiceIssuedAt === null) {
        return step(
          "Issue the balance invoice",
          "pay",
          "The work is approved. Issue the client balance invoice.",
        );
      }
      return step(
        "Complete the project",
        "submissions",
        "The work is approved. Mark the project completed.",
      );
    }

    case "completed":
      if (unverifiedPayment) {
        return step(
          "Verify a client payment",
          "pay",
          "A client transfer is recorded but not verified yet.",
        );
      }
      if (
        f.milestones.some(
          (m) =>
            (m.kind === "deposit" || m.kind === "balance") && m.verificationStatus !== "verified",
        )
      ) {
        return step(
          "Record the client balance",
          "pay",
          "The project is completed. Waiting for the client balance.",
          "client",
        );
      }
      return step(
        "View project history",
        "activity",
        "This project is completed and fully paid by the client.",
        "nobody",
      );

    default:
      return step("Open the overview", "overview", "Check the project status.", "nobody");
  }
}
