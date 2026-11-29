import type { Metadata } from "next";
import { Suspense } from "react";

import { WorkspaceEmptyState } from "@/components/workspace/empty-state";
import { SectionLoading } from "@/components/workspace/section-loading";
import { projectSectionHref } from "@/features/projects/sections";
import { projectFlags, showsSubmissionReview } from "@/features/projects/workspace";
import { requireProjectDetail, workspaceProjectId } from "@/features/projects/workspace-data";
import { sendableComments } from "@/features/review/moderation";
import { getReviewQueue } from "@/features/review/queries";
import { formatTimecode } from "@/features/review/timecode";
import { AdminReviewPanel } from "@/features/submissions/components/panels";
import { getSubmissionData } from "@/features/submissions/queries";

export const metadata: Metadata = { title: "Submissions · Project · Admin · EDITSTATION" };

// Submissions section (UX-1): submission review, change requests and completing the project.
// The review panel is unchanged apart from the approved review comments to send (Phase 3a).
export default function ProjectSubmissionsPage({
  params,
}: PageProps<"/admin/projects/[id]/submissions">) {
  return (
    <Suspense fallback={<SectionLoading />}>
      <SubmissionsContent params={params} />
    </Suspense>
  );
}

async function SubmissionsContent({ params }: { params: Promise<{ id: string }> }) {
  const id = await workspaceProjectId(params);
  const [detail, submissionData, approved] = await Promise.all([
    requireProjectDetail(id),
    getSubmissionData(id),
    // Approved review comments not yet sent: ticked when requesting changes (Phase 3a).
    getReviewQueue({ status: "approved_for_editor", projectId: id }),
  ]);
  const { project: p } = detail;
  const { status, archived } = projectFlags(p);

  if (!showsSubmissionReview(status, submissionData.submissions.length)) {
    return (
      <WorkspaceEmptyState
        title="No submissions yet"
        action={{ href: projectSectionHref(p.id, "editor"), label: "Open the editor section" }}
      >
        Submissions appear here once a confirmed editor has started work and sends a version.
      </WorkspaceEmptyState>
    );
  }

  const pending = submissionData.submissions.find((s) => !s.outcome);
  const sendable = pending
    ? {
        [pending.id]: sendableComments(approved.items, pending.id)
          .sort((a, b) => a.positionMs - b.positionMs)
          .map((c) => ({
            id: c.id,
            timecode: formatTimecode(c.positionMs),
            instruction: c.editorInstruction ?? "",
          })),
      }
    : {};

  return (
    <AdminReviewPanel
      projectId={p.id}
      projectStatus={archived ? "archived" : status}
      revisionAllowance={p.revision_allowance}
      data={submissionData}
      sendableComments={sendable}
      sendableError={approved.error}
    />
  );
}
