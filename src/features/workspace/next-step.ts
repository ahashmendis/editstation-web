// The editor's one next step on a project (UX-2). Pure: the real state in, one primary action out,
// with who owns the move. The button only opens the section that holds the action; it never
// performs it. The gates mirror the editor panels: the offer reply (RespondForms only while the
// project is open), the start gate (EditorConfirmationPanel), submitting (EditorSubmissionsPanel:
// in_progress or revision_requested, nothing waiting for review, no disputed request, no blocked
// request) and the change-request buttons (blocked by the revision gate).

import type { AssignmentStatus } from "@/features/access/constants";
import type { RevisionGate } from "@/features/adjustments/constants";
import type { ProjectStatus } from "@/features/projects/constants";
import type { RevisionStatus } from "@/features/submissions/constants";

import type { EditorProjectSection } from "./sections";

export type StepOwner = "you" | "studio" | "nobody";

export type EditorNextStepKey =
  | "answer_pay_offer"
  | "no_offer"
  | "cancelled"
  | "on_hold"
  | "reply_offer"
  | "replies_paused"
  | "counteroffer_pending"
  | "awaiting_confirmation"
  | "offer_closed"
  | "check_start"
  | "send_interpretation"
  | "interpretation_in_review"
  | "waiting_for_terms"
  | "confirm_brief"
  | "reconfirm_brief"
  | "waiting_for_deposit"
  | "start_work"
  | "submit_work"
  | "submission_in_review"
  | "acknowledge_revision"
  | "start_revision"
  | "submit_revision"
  | "revision_blocked_pay"
  | "revision_blocked_scope"
  | "revision_check"
  | "revision_disputed"
  | "approved"
  | "completed";

export type EditorNextStep = {
  key: EditorNextStepKey;
  /** The button text (it opens `section`). */
  label: string;
  /** One sentence on what is happening, for lists and the header. */
  detail: string;
  by: StepOwner;
  section: EditorProjectSection;
};

/** The editor-facing start gate (get_assignment_gate plus the confirmation panel's inputs). */
export type EditorGateFacts = {
  compensationApproved: boolean;
  interpretationRequired: boolean;
  interpretationAccepted: boolean;
  /** The latest interpretation is sent and waiting for the studio. */
  interpretationSubmitted: boolean;
  briefConfirmed: boolean;
  /** A brief version was confirmed before (so a new confirmation is a re-confirmation). */
  confirmedBefore: boolean;
  depositVerified: boolean;
  ready: boolean;
  /** The project has a deadline and the assignment an agreed amount and currency. */
  termsSet: boolean;
};

export type EditorNextStepState = {
  projectStatus: ProjectStatus;
  /** The editor's driving assignment on this project, or null (an opportunity with no offer). */
  assignmentStatus: AssignmentStatus | null;
  /** Only known on pages that read the gate; lists without it get a neutral "check" step. */
  gate?: EditorGateFacts | null;
  /** A submission of this assignment is waiting for review. */
  pendingSubmission?: boolean;
  /** The open change request of this assignment (requested, acknowledged, in progress, disputed). */
  openRevision?: { status: RevisionStatus; gate?: RevisionGate | "unknown" } | null;
  /** Extra pay (or cancellation) offers waiting for this editor's answer. */
  openPayOffers?: number;
};

export const STEP_OWNER_LABEL: Record<StepOwner, string> = {
  you: "Your move",
  studio: "Waiting on the studio",
  nobody: "Nothing to do",
};

const step = (
  key: EditorNextStepKey,
  label: string,
  detail: string,
  by: StepOwner,
  section: EditorProjectSection,
): EditorNextStep => ({ key, label, detail, by, section });

const WORKING: readonly AssignmentStatus[] = ["confirmed", "in_progress"];

function startGateStep(gate: EditorGateFacts, started: boolean): EditorNextStep | null {
  const interpretationOk = !gate.interpretationRequired || gate.interpretationAccepted;
  if (!interpretationOk) {
    return gate.interpretationSubmitted
      ? step(
          "interpretation_in_review",
          "View your interpretation",
          "The studio is reviewing your interpretation.",
          "studio",
          "brief",
        )
      : step(
          "send_interpretation",
          "Send your interpretation",
          "The studio asks how you will use the references before you start.",
          "you",
          "brief",
        );
  }
  if (!gate.briefConfirmed) {
    if (!gate.compensationApproved || !gate.termsSet) {
      return step(
        "waiting_for_terms",
        "View the start checklist",
        "The studio is still setting the pay or the deadline.",
        "studio",
        "brief",
      );
    }
    return gate.confirmedBefore
      ? step(
          "reconfirm_brief",
          "Confirm the brief again",
          "The brief, deadline or pay changed. Confirm again to continue.",
          "you",
          "brief",
        )
      : step(
          "confirm_brief",
          "Confirm the brief",
          "Confirm the brief version, deadline and pay.",
          "you",
          "brief",
        );
  }
  if (started) return null;
  if (!gate.depositVerified) {
    return step(
      "waiting_for_deposit",
      "View the start checklist",
      "Waiting for the client deposit. Start work unlocks once the studio confirms it.",
      "studio",
      "brief",
    );
  }
  return gate.ready
    ? step("start_work", "Start work", "Everything is ready. Start work.", "you", "brief")
    : step(
        "check_start",
        "View the start checklist",
        "Start work unlocks when every item is done.",
        "studio",
        "brief",
      );
}

function revisionStep(
  open: NonNullable<EditorNextStepState["openRevision"]>,
): EditorNextStep | null {
  switch (open.status) {
    case "requested":
      switch (open.gate ?? "ok") {
        case "needs_extra_pay":
          return step(
            "revision_blocked_pay",
            "View the change request",
            "This change needs extra pay agreed before you begin.",
            "studio",
            "feedback",
          );
        case "waiting_for_scope_approval":
          return step(
            "revision_blocked_scope",
            "View the change request",
            "The studio is still confirming this scope change.",
            "studio",
            "feedback",
          );
        case "unknown":
          return step(
            "revision_check",
            "View the change request",
            "Open the change request to see whether you can begin.",
            "you",
            "feedback",
          );
        default:
          return step(
            "acknowledge_revision",
            "Acknowledge the change request",
            "The studio asked for changes. Acknowledge the request.",
            "you",
            "feedback",
          );
      }
    case "acknowledged":
      return step(
        "start_revision",
        "Start the revision",
        "You acknowledged the request. Start the revision when you begin.",
        "you",
        "feedback",
      );
    case "in_progress":
      return step(
        "submit_revision",
        "Submit the revised version",
        "Send the revised version when it is ready.",
        "you",
        "submissions",
      );
    case "disputed":
      return step(
        "revision_disputed",
        "View the change request",
        "The studio is discussing the last review. You can resubmit once it is classified.",
        "studio",
        "feedback",
      );
    default:
      return null;
  }
}

export function editorNextStep(s: EditorNextStepState): EditorNextStep {
  // An offer of extra pay (or a cancellation settlement) waits on the editor whatever the stage.
  if (s.assignmentStatus !== null && (s.openPayOffers ?? 0) > 0) {
    return step(
      "answer_pay_offer",
      "Answer the pay offer",
      "The studio sent you an offer to accept or decline.",
      "you",
      "pay",
    );
  }
  if (s.assignmentStatus === null) {
    return step(
      "no_offer",
      "View the summary",
      "No offer yet. The studio sends one if they want to work with you on this.",
      "studio",
      "overview",
    );
  }
  if (s.projectStatus === "cancelled") {
    return step(
      "cancelled",
      "View the project",
      "This project was cancelled.",
      "nobody",
      "overview",
    );
  }
  if (s.projectStatus === "on_hold") {
    return step(
      "on_hold",
      "View the project",
      "The studio has paused this project.",
      "studio",
      "overview",
    );
  }

  switch (s.assignmentStatus) {
    case "offered":
      return s.projectStatus === "open"
        ? step(
            "reply_offer",
            "Reply to the offer",
            "Accept, decline or propose a different amount.",
            "you",
            "overview",
          )
        : step(
            "replies_paused",
            "View the offer",
            "Replies are paused while the project is not open.",
            "studio",
            "overview",
          );
    case "counteroffer_pending":
      return step(
        "counteroffer_pending",
        "View your counteroffer",
        "The studio will reply to your counteroffer.",
        "studio",
        "overview",
      );
    case "accepted":
      return step(
        "awaiting_confirmation",
        "View the offer",
        "You accepted. The studio confirms one editor for the project.",
        "studio",
        "overview",
      );
  }

  if (!WORKING.includes(s.assignmentStatus)) {
    return step(
      "offer_closed",
      "View the project",
      "This offer is closed. A new offer shows here if the studio sends one.",
      "nobody",
      "overview",
    );
  }

  const started = s.assignmentStatus === "in_progress";
  if (s.gate) {
    const gateStep = startGateStep(s.gate, started);
    if (gateStep) return gateStep;
  } else if (!started) {
    // Confirmed but not started, and the gate was not read (a list over its gate-read limit) or
    // could not be read: never guess that the editor can act. Neutral step, owned by the studio,
    // and in no "your move" queue; the project page reads the gate and says exactly what is next.
    return step(
      "check_start",
      "View the start checklist",
      "Open the project to see what is needed before you start.",
      "studio",
      "brief",
    );
  }

  switch (s.projectStatus) {
    case "in_progress":
      if (s.pendingSubmission) {
        return step(
          "submission_in_review",
          "View your submission",
          "The studio is reviewing your submission.",
          "studio",
          "submissions",
        );
      }
      return step(
        "submit_work",
        "Submit your work",
        "Send your work when it is ready.",
        "you",
        "submissions",
      );
    case "in_review":
      return step(
        "submission_in_review",
        "View your submission",
        "The studio is reviewing your submission.",
        "studio",
        "submissions",
      );
    case "revision_requested": {
      const r = s.openRevision ? revisionStep(s.openRevision) : null;
      if (r) return r;
      if (s.pendingSubmission) {
        return step(
          "submission_in_review",
          "View your submission",
          "The studio is reviewing your submission.",
          "studio",
          "submissions",
        );
      }
      return step(
        "submit_revision",
        "Submit the revised version",
        "Send the revised version when it is ready.",
        "you",
        "submissions",
      );
    }
    case "approved":
      return step(
        "approved",
        "View the approved work",
        "The studio approved your work and will complete the project.",
        "studio",
        "submissions",
      );
    case "completed":
      return step("completed", "View your pay", "This project is completed.", "nobody", "pay");
    default:
      // Started work on a project that is not in a working status (should not happen): the
      // checklist explains the state.
      return step(
        "check_start",
        "View the start checklist",
        "Check what is needed before you continue.",
        started ? "studio" : "you",
        "brief",
      );
  }
}

/**
 * The step that decides which work queue a project is in (dashboard counts, My projects filters):
 * the same rules with any waiting pay offer set aside. A pay offer still comes first as the
 * project's primary button (`editorNextStep`), but it must not hide other pending work: a project
 * with an offer to answer AND a brief to confirm counts in both "Extra pay offers" and "Briefs to
 * confirm".
 */
export function editorQueueStep(s: EditorNextStepState): EditorNextStep {
  return editorNextStep({ ...s, openPayOffers: 0 });
}
