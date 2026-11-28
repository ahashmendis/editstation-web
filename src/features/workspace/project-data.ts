import "server-only";

import { notFound } from "next/navigation";
import { cache } from "react";
import { z } from "zod";

import { getEditorProject } from "@/features/access/queries";
import type { RevisionGate } from "@/features/adjustments/constants";
import { getRevisionGates, listMyAdjustments } from "@/features/adjustments/queries";
import { getConfirmationData } from "@/features/confirmation/queries";
import { getSubmissionData } from "@/features/submissions/queries";
import { OPEN_REVISION_STATUSES } from "@/features/submissions/constants";
import { requireActiveEditor } from "@/lib/auth/access";

import { editorNextStep, type EditorNextStep } from "./next-step";
import { gateFacts } from "./step-facts";

// Reads for the editor project workspace (UX-2). Same queries as the Phase 1 single page, now
// shared by the header and each section. `cache` only de-duplicates within one request (the
// header and the section render in the same request); nothing is kept across requests, and every
// read goes through the signed-in editor's own RLS.

/** Active-editor gate and id check for a section; an invalid id is a 404, never a query. */
export async function editorProjectId(params: Promise<{ id: string }>): Promise<string> {
  await requireActiveEditor();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  return id;
}

const loadProject = cache((id: string) => getEditorProject(id));

/** The project as this editor sees it, or a 404 (RLS shows nothing without access). */
export async function requireEditorProject(id: string) {
  const detail = await loadProject(id);
  // RLS shows nothing when the editor has no access: same answer as a project that does not exist.
  if (!detail) notFound();
  return detail;
}

export type EditorProjectDetail = Awaited<ReturnType<typeof requireEditorProject>>;

/** The confirmed or started assignment, if this editor is working on the project. */
export function workingAssignment(detail: EditorProjectDetail) {
  return detail.assignments.find((a) => a.status === "confirmed" || a.status === "in_progress");
}

/**
 * Confirmation gate, submissions, change-request gates and pay offers: what the overview, the
 * working sections and the next step need (the same reads and conditions as before).
 */
export const loadEditorWork = cache(async (id: string) => {
  const detail = await requireEditorProject(id);
  const { project: p } = detail;
  const working = workingAssignment(detail);
  const [confirmations, submissionData] = working
    ? await Promise.all([getConfirmationData([working.id]), getSubmissionData(p.id)])
    : ([null, null] as const);
  const confirmation = working ? (confirmations?.get(working.id) ?? null) : null;
  // Offers show whenever the editor can see the project (also cancellation offers on an ended
  // assignment); gates only matter while working.
  const [offers, gates] = await Promise.all([
    listMyAdjustments(p.id),
    working
      ? getRevisionGates(
          (submissionData?.revisions ?? [])
            .filter((r) => r.assignmentId === working.id && r.status === "requested")
            .map((r) => r.id),
        )
      : Promise.resolve({} as Record<string, RevisionGate | "unknown">),
  ]);
  return { detail, working, confirmation, submissionData, offers, gates };
});

export type EditorWork = Awaited<ReturnType<typeof loadEditorWork>>;

/** The project's one next step from the real state. */
export function workNextStep(work: EditorWork): EditorNextStep {
  const { detail, working, confirmation, submissionData, offers, gates } = work;
  const subs = working
    ? (submissionData?.submissions ?? []).filter((s) => s.assignmentId === working.id)
    : [];
  const open = working
    ? (submissionData?.revisions ?? []).find(
        (r) => r.assignmentId === working.id && OPEN_REVISION_STATUSES.includes(r.status),
      )
    : undefined;
  return editorNextStep({
    projectStatus: detail.project.status,
    assignmentStatus: working?.status ?? detail.current?.status ?? null,
    gate: working
      ? gateFacts(confirmation?.gate, confirmation?.interpretations[0]?.status ?? null, {
          deadline: detail.project.deadline,
          agreed: working.agreedAmount !== null && working.agreedCurrency !== null,
        })
      : undefined,
    pendingSubmission: subs.some((s) => s.outcome === null),
    openRevision: open
      ? {
          status: open.status,
          gate: open.status === "requested" ? (gates[open.id] ?? "ok") : undefined,
        }
      : null,
    openPayOffers: offers.filter((o) => o.status === "offered").length,
  });
}
