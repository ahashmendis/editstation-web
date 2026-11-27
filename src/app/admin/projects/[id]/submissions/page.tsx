import type { Metadata } from "next";
import { Suspense } from "react";

import { WorkspaceEmptyState } from "@/components/workspace/empty-state";
import { SectionLoading } from "@/components/workspace/section-loading";
import { projectSectionHref } from "@/features/projects/sections";
import { projectFlags, showsSubmissionReview } from "@/features/projects/workspace";
import { requireProjectDetail, workspaceProjectId } from "@/features/projects/workspace-data";
import { AdminReviewPanel } from "@/features/submissions/components/panels";
import { getSubmissionData } from "@/features/submissions/queries";

export const metadata: Metadata = { title: "Submissions · Project · Admin · EDITSTATION" };

// Submissions section (UX-1): submission review, change requests and completing the project.
// The review panel is unchanged.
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
  const [detail, submissionData] = await Promise.all([
    requireProjectDetail(id),
    getSubmissionData(id),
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

  return (
    <AdminReviewPanel
      projectId={p.id}
      projectStatus={archived ? "archived" : status}
      revisionAllowance={p.revision_allowance}
      data={submissionData}
    />
  );
}
