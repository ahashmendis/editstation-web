// Pure rules the admin project workspace pages share. They were inline on the single project
// page before UX-1 and are unchanged; they only decide which panels and buttons to show (the
// database is the real gate).

import type { ProjectStatus } from "./constants";

type AssignmentLike = { status: string };

/** The confirmed or started assignments (the "working" editor). */
export function workingAssignments<T extends AssignmentLike>(assignments: readonly T[]): T[] {
  return assignments.filter((a) => a.status === "confirmed" || a.status === "in_progress");
}

/** A settlement applies to an assigned or started project with a confirmed editor (spec §4.6). */
export function isSettleable(p: {
  hasSettlement: boolean;
  archived: boolean;
  workingCount: number;
  status: ProjectStatus;
  statusBeforeHold: ProjectStatus | null;
}): boolean {
  return (
    !p.hasSettlement &&
    !p.archived &&
    p.workingCount > 0 &&
    (["assigned", "in_progress", "in_review", "revision_requested"].includes(p.status) ||
      (p.status === "on_hold" && p.statusBeforeHold === "assigned"))
  );
}

const STARTED: readonly ProjectStatus[] = [
  "in_progress",
  "in_review",
  "revision_requested",
  "approved",
  "completed",
];

/** Work has started (client billing: the deposit can no longer be corrected). */
export function workStarted(status: ProjectStatus, assignments: readonly AssignmentLike[]) {
  return assignments.some((a) => a.status === "in_progress") || STARTED.includes(status);
}

/** The submission review panel shows once there is a submission or the work has started. */
export function showsSubmissionReview(status: ProjectStatus, submissionCount: number) {
  return submissionCount > 0 || STARTED.includes(status);
}

/** Status flags every workspace page uses (archived or cancelled projects refuse edits). */
export function projectFlags(p: {
  status: string;
  archived_at: string | null;
  first_opened_at: string | null;
}) {
  const status = p.status as ProjectStatus;
  const archived = p.archived_at !== null;
  return {
    status,
    archived,
    locked: archived || status === "cancelled",
    opened: p.first_opened_at !== null,
  };
}
