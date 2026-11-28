import { formatDay, isClosedStatus, isPaymentDue } from "./constants";
import { CLIENT_NEW_PROJECT_HREF, clientProjectHref } from "./sections";

/**
 * The facts a client's next step is derived from: only fields of the client-safe projection (the
 * mapped status key and the mapped payment status of each milestone). Nothing internal (editor,
 * deadline, raw statuses, pay) can reach this function.
 */
export type ClientStepState = {
  projectId: string;
  /** The mapped client status key (private.client_status_key). */
  clientStatus: string;
  milestones: readonly { payment_status: string; due_date: string | null }[];
};

/** Who moves next: the client ("you"), the studio, or nobody (the project is closed). */
export type ClientStepOwner = "you" | "studio" | "nobody";

export type ClientNextStep = {
  by: ClientStepOwner;
  /** Plain-language "what happens next". */
  text: string;
  /** The one button, when there is something to open. It only navigates. */
  action: { label: string; href: string } | null;
};

const STUDIO_TEXT: Record<string, string> = {
  received: "The studio is preparing your project. Updates appear here as the project moves.",
  planning: "The studio is planning the edit. Updates appear here as the work moves along.",
  in_production: "Your video is being edited. Updates appear here as the project moves.",
  finalising: "The studio is preparing the final version for you.",
  revisions_in_progress: "The studio is working on the changes you asked for.",
};

/** Earliest due date first; payments without a due date last. */
function soonestDue(dates: (string | null)[]): string | null {
  const known = dates.filter((d): d is string => Boolean(d)).sort();
  return known[0] ?? null;
}

/**
 * The client's next step on one project. Order:
 * 1. A cancelled project never asks the client to pay. On cancellation the studio settles the
 *    client side (admin_settle_cancellation, Phase 12D2): the charge is a percentage of the
 *    deposit and balance, verified money above it is refunded, and an amount still owed is only
 *    recorded; an invoice left open is not voided, so its "Awaiting payment" amount may no longer
 *    be what is owed. The studio confirms any payment with the client; the Payments section still
 *    lists the milestones as they stand.
 * 2. A payment waiting for the client (also on a paused project, e.g. held for an unpaid deposit,
 *    and on a completed project with the balance due: the money is owed).
 * 3. A pause; then a completed project (offer to start another); then a payment being
 *    confirmed; then the studio's stage.
 */
export function clientNextStep(state: ClientStepState): ClientNextStep {
  const waiting = state.milestones.filter((m) => isPaymentDue(m.payment_status));
  if (state.clientStatus === "cancelled") {
    const open =
      waiting.length > 0 || state.milestones.some((m) => m.payment_status === "confirming");
    return {
      by: open ? "studio" : "nobody",
      text: open
        ? "This project was cancelled. The studio will confirm any payment details with you."
        : "This project was cancelled. When you are ready, you can start a new project.",
      action: { label: "Start another project", href: CLIENT_NEW_PROJECT_HREF },
    };
  }

  if (waiting.length > 0) {
    const due = formatDay(soonestDue(waiting.map((m) => m.due_date)));
    const what =
      waiting.length === 1
        ? "A payment is waiting for you"
        : `${waiting.length} payments are waiting for you`;
    return {
      by: "you",
      text: due ? `${what}. The next one is due ${due}.` : `${what}.`,
      action: {
        label: "See payment details",
        href: clientProjectHref(state.projectId, "payments"),
      },
    };
  }

  if (state.clientStatus === "on_hold") {
    return {
      by: "studio",
      text: "Work is paused. Updates appear here as the project moves.",
      action: null,
    };
  }

  if (isClosedStatus(state.clientStatus)) {
    return {
      by: "nobody",
      text: "This project is finished. When you need another video, start a new project.",
      action: { label: "Start another project", href: CLIENT_NEW_PROJECT_HREF },
    };
  }

  if (state.milestones.some((m) => m.payment_status === "confirming")) {
    return {
      by: "studio",
      text: "The studio has your payment and is confirming it. Nothing to do for now.",
      action: null,
    };
  }

  return {
    by: "studio",
    text: STUDIO_TEXT[state.clientStatus] ?? "The studio will share updates here.",
    action: null,
  };
}

export const STEP_OWNER_LABEL: Record<ClientStepOwner, string> = {
  you: "Your move",
  studio: "Waiting on the studio",
  nobody: "Nothing to do",
};
