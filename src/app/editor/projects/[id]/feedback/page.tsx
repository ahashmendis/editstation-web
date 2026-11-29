import type { Metadata } from "next";
import { Suspense } from "react";

import { SectionLoading } from "@/components/workspace/section-loading";
import { EditorAdjustmentOffers } from "@/features/adjustments/components/panels";
import { EditorFeedbackItems } from "@/features/review/components/editor-feedback-items";
import { getEditorFeedbackItems } from "@/features/review/queries";
import { EditorSubmissionsPanel } from "@/features/submissions/components/panels";
import { NotStarted } from "@/features/workspace/components/project-sections";
import { editorProjectId, loadEditorWork } from "@/features/workspace/project-data";

export const metadata: Metadata = {
  title: "Feedback and revisions · Project · Editor · EDITSTATION",
};

// Feedback & revisions section (UX-2): the studio's change requests with Acknowledge / Start
// (the panel is unchanged). Extra pay offers tied to a change request show above it, because a
// blocked request tells the editor to accept "the extra pay offer above"; every offer is also on
// the Pay section. Phase 3a: the timecoded notes the studio approved and sent with a change request
// show below it, grouped by round (never the reviewer's own words).
export default function EditorProjectFeedbackPage({
  params,
}: PageProps<"/editor/projects/[id]/feedback">) {
  return (
    <Suspense fallback={<SectionLoading />}>
      <FeedbackContent params={params} />
    </Suspense>
  );
}

async function FeedbackContent({ params }: { params: Promise<{ id: string }> }) {
  const id = await editorProjectId(params);
  const [{ detail, working, submissionData, gates, offers }, items] = await Promise.all([
    loadEditorWork(id),
    getEditorFeedbackItems(id),
  ]);
  const p = detail.project;
  if (working?.status !== "in_progress" || !submissionData) {
    return <NotStarted what="Change requests" projectId={p.id} />;
  }
  // "Open your version": the editor's own submission link for each version they submitted.
  const submissionLinks = Object.fromEntries(
    submissionData.submissions
      .filter((s) => s.assignmentId === working.id)
      .map((s) => [s.version, s.link]),
  );
  return (
    <>
      <EditorAdjustmentOffers offers={offers.filter((o) => o.revisionRequestId !== null)} />
      <EditorSubmissionsPanel
        projectId={p.id}
        assignmentId={working.id}
        projectStatus={p.status}
        data={submissionData}
        gates={gates}
        show="revisions"
      />
      <EditorFeedbackItems items={items} submissionLinks={submissionLinks} />
    </>
  );
}
