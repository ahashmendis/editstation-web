import type { StatusTone } from "@/components/status-pill";
import { StatusChip } from "@/components/workspace/status-chip";

import { PROJECT_STATUS_LABEL, type ProjectStatus } from "../constants";
import { WAITING_ON_LABEL, type WaitingOn } from "../next-step";

/** Tone per project status: warning = needs the admin, info = moving, success = done. */
export const PROJECT_STATUS_TONE: Record<ProjectStatus, StatusTone> = {
  draft: "neutral",
  open: "info",
  assigned: "info",
  in_progress: "info",
  in_review: "warning",
  revision_requested: "info",
  approved: "success",
  completed: "success",
  on_hold: "warning",
  cancelled: "danger",
};

export function ProjectStatusChip({ status }: { status: ProjectStatus }) {
  return (
    <StatusChip
      tone={PROJECT_STATUS_TONE[status]}
    >{`Status: ${PROJECT_STATUS_LABEL[status]}`}</StatusChip>
  );
}

const WAITING_TONE: Record<WaitingOn, StatusTone> = {
  admin: "warning",
  editor: "info",
  client: "info",
  nobody: "neutral",
};

export function WaitingOnChip({ waitingOn }: { waitingOn: WaitingOn }) {
  return <StatusChip tone={WAITING_TONE[waitingOn]}>{WAITING_ON_LABEL[waitingOn]}</StatusChip>;
}
