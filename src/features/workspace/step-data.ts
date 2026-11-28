import "server-only";

import type { RevisionGate } from "@/features/adjustments/constants";
import { getRevisionGates, listMyAdjustments } from "@/features/adjustments/queries";
import { getConfirmationData } from "@/features/confirmation/queries";

import { isActiveStage, isWorkingAssignment, type ProjectListRow } from "./model";
import {
  editorNextStep,
  editorQueueStep,
  type EditorGateFacts,
  type EditorNextStep,
} from "./next-step";
import type { EditorWorkspace } from "./queries";
import { gateFacts, rowStepState } from "./step-facts";

// Reads the extra facts the next step needs for a list of the editor's own projects (UX-2), all
// through the editor's own RLS and existing functions: the start gate of ongoing work, the gate of
// change requests not yet begun, and waiting pay offers. Each read fails on its own: a missing
// gate falls back to a neutral "check" step owned by the studio, never to a guess that the editor
// can act.

/**
 * The start gate is one database call per assignment, so a list reads it for at most this many
 * ongoing projects (most recently assigned first). Rows past the limit get the neutral "View the
 * start checklist" step (owner Studio, in no "your move" queue) until the editor opens the
 * project, whose page always reads the gate.
 */
export const GATE_LIMIT = 50;

export type RowWithStep = ProjectListRow & {
  /** The primary button: a waiting pay offer comes first. */
  nextStep: EditorNextStep;
  /** The work queue (counts and filters): the same rules with any pay offer set aside. */
  queueStep: EditorNextStep;
};

export async function withNextSteps(
  workspace: EditorWorkspace,
): Promise<{ rows: RowWithStep[]; openPayOffers: number }> {
  const working = workspace.rows
    .filter((r) => isWorkingAssignment(r.assignmentStatus) && isActiveStage(r.stage))
    .slice(0, GATE_LIMIT);
  const requested = workspace.rows
    .map((r) => r.openRevision)
    .filter((r): r is NonNullable<typeof r> => r?.status === "requested")
    .map((r) => r.id);

  const [confirmations, revisionGates, offers] = await Promise.all([
    getConfirmationData(working.map((r) => r.assignmentId)).catch(() => null),
    getRevisionGates(requested).catch(
      () =>
        Object.fromEntries(requested.map((id) => [id, "unknown"])) as Record<
          string,
          RevisionGate | "unknown"
        >,
    ),
    listMyAdjustments().catch(() => null),
  ]);

  const gates = new Map<string, EditorGateFacts | null>();
  if (confirmations) {
    for (const r of working) {
      const c = confirmations.get(r.assignmentId);
      gates.set(
        r.assignmentId,
        gateFacts(c?.gate, c?.interpretations[0]?.status ?? null, {
          deadline: r.projectDeadline,
          agreed: r.agreed,
        }),
      );
    }
  }
  const payOffers = new Map<string, number>();
  for (const o of offers ?? []) {
    if (o.status === "offered") payOffers.set(o.projectId, (payOffers.get(o.projectId) ?? 0) + 1);
  }

  return {
    rows: workspace.rows.map((r) => {
      const state = rowStepState(r, { gates, revisionGates, payOffers });
      return { ...r, nextStep: editorNextStep(state), queueStep: editorQueueStep(state) };
    }),
    openPayOffers: [...payOffers.values()].reduce((a, b) => a + b, 0),
  };
}
