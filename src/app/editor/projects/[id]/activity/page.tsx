import type { Metadata } from "next";
import { Suspense } from "react";

import { SectionLoading } from "@/components/workspace/section-loading";
import { ProjectActivity } from "@/features/workspace/components/project-sections";
import { editorProjectId, requireEditorProject } from "@/features/workspace/project-data";

export const metadata: Metadata = { title: "Activity · Project · Editor · EDITSTATION" };

// Activity section (UX-2): offers, confirmations, submissions and change requests this editor can
// already read (no amounts, no admin notes).
export default function EditorProjectActivityPage({
  params,
}: PageProps<"/editor/projects/[id]/activity">) {
  return (
    <Suspense fallback={<SectionLoading />}>
      <ActivityContent params={params} />
    </Suspense>
  );
}

async function ActivityContent({ params }: { params: Promise<{ id: string }> }) {
  const id = await editorProjectId(params);
  const detail = await requireEditorProject(id);
  return (
    <ProjectActivity
      projectId={detail.project.id}
      negotiations={detail.negotiations}
      assignments={detail.assignments}
    />
  );
}
