import type { Metadata } from "next";
import { Suspense } from "react";

import { SectionLoading } from "@/components/workspace/section-loading";
import { EditorSubmissionsPanel } from "@/features/submissions/components/panels";
import { NotStarted } from "@/features/workspace/components/project-sections";
import { editorProjectId, loadEditorWork } from "@/features/workspace/project-data";

export const metadata: Metadata = { title: "Submissions · Project · Editor · EDITSTATION" };

// Submissions section (UX-2): submit work or a revised version, the numbered versions and their
// outcomes. The panel is unchanged (it decides when submitting is allowed).
export default function EditorProjectSubmissionsPage({
  params,
}: PageProps<"/editor/projects/[id]/submissions">) {
  return (
    <Suspense fallback={<SectionLoading />}>
      <SubmissionsContent params={params} />
    </Suspense>
  );
}

async function SubmissionsContent({ params }: { params: Promise<{ id: string }> }) {
  const id = await editorProjectId(params);
  const { detail, working, submissionData, gates } = await loadEditorWork(id);
  const p = detail.project;
  if (working?.status !== "in_progress" || !submissionData) {
    return <NotStarted what="Submissions" projectId={p.id} />;
  }
  return (
    <EditorSubmissionsPanel
      projectId={p.id}
      assignmentId={working.id}
      projectStatus={p.status}
      data={submissionData}
      gates={gates}
      show="submissions"
    />
  );
}
