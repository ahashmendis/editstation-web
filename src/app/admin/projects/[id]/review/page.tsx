import type { Metadata } from "next";
import { Suspense } from "react";

import { WorkspaceEmptyState } from "@/components/workspace/empty-state";
import { SectionLoading } from "@/components/workspace/section-loading";
import { projectSectionHref } from "@/features/projects/sections";
import { projectFlags } from "@/features/projects/workspace";
import { requireProjectDetail, workspaceProjectId } from "@/features/projects/workspace-data";
import { AdminVideoReviewCard } from "@/features/review/components/admin-review-card";
import { getAdminReviewData } from "@/features/review/queries";
import { getSubmissionData } from "@/features/submissions/queries";

export const metadata: Metadata = { title: "Video review · Project · Admin · EDITSTATION" };

// Video review section (UX-1): the Phase 2a client review card (review links, comments per
// version), unchanged.
export default function ProjectReviewPage({ params }: PageProps<"/admin/projects/[id]/review">) {
  return (
    <Suspense fallback={<SectionLoading />}>
      <ReviewContent params={params} />
    </Suspense>
  );
}

async function ReviewContent({ params }: { params: Promise<{ id: string }> }) {
  const id = await workspaceProjectId(params);
  const [detail, submissionData, reviews] = await Promise.all([
    requireProjectDetail(id),
    getSubmissionData(id),
    getAdminReviewData(id),
  ]);
  const { project: p } = detail;
  const { archived } = projectFlags(p);

  if (submissionData.submissions.length === 0 && reviews.sessions.length === 0) {
    return (
      <WorkspaceEmptyState
        title="Nothing to review yet"
        action={{ href: projectSectionHref(p.id, "submissions"), label: "Open submissions" }}
      >
        A client review can start once the editor has submitted a version.
      </WorkspaceEmptyState>
    );
  }

  return (
    <AdminVideoReviewCard
      projectId={p.id}
      versions={submissionData.submissions.map((sub) => ({ id: sub.id, version: sub.version }))}
      data={reviews}
      archived={archived}
    />
  );
}
