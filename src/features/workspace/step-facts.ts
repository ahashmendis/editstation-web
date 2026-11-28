// Pure glue between what the editor can read and `editorNextStep` (UX-2): the start gate facts as
// the confirmation panel reads them, and one list row's state. No database access here.

import type { RevisionGate } from "@/features/adjustments/constants";
import type { GateRow, InterpretationStatus } from "@/features/confirmation/constants";

import type { ProjectListRow } from "./model";
import type { EditorGateFacts, EditorNextStepState } from "./next-step";

/**
 * The gate as EditorConfirmationPanel sees it. `deadline` is the project's deadline and `agreed`
 * whether the assignment has an agreed amount and currency: the same facts on the project page and
 * on the lists, so both always show the same step.
 */
export function gateFacts(
  gate: GateRow | null | undefined,
  latestInterpretation: InterpretationStatus | null,
  terms: { deadline: string | null; agreed: boolean },
): EditorGateFacts | null {
  if (!gate) return null;
  return {
    compensationApproved: gate.compensation_approved,
    interpretationRequired: gate.interpretation_required,
    interpretationAccepted: gate.interpretation_accepted,
    interpretationSubmitted: latestInterpretation === "submitted",
    briefConfirmed: gate.brief_confirmed,
    confirmedBefore: gate.confirmed_brief_version !== null,
    depositVerified: gate.client_deposit_verified,
    ready: gate.ready,
    termsSet: terms.deadline !== null && terms.agreed,
  };
}

/** One My projects / dashboard row as next-step state. */
export function rowStepState(
  row: ProjectListRow,
  extra: {
    /** Gate per assignment id; a missing entry means "not read". */
    gates?: Map<string, EditorGateFacts | null>;
    /** Revision gate per change-request id (only requests not yet begun). */
    revisionGates?: Record<string, RevisionGate | "unknown">;
    /** Waiting pay offers per project id. */
    payOffers?: Map<string, number>;
  } = {},
): EditorNextStepState {
  const open = row.openRevision;
  return {
    projectStatus: row.projectStatus,
    assignmentStatus: row.assignmentStatus,
    gate: extra.gates?.has(row.assignmentId) ? extra.gates.get(row.assignmentId) : undefined,
    pendingSubmission: row.pendingSubmission,
    openRevision: open
      ? {
          status: open.status,
          gate: open.status === "requested" ? (extra.revisionGates?.[open.id] ?? "ok") : undefined,
        }
      : null,
    openPayOffers: extra.payOffers?.get(row.id) ?? 0,
  };
}
