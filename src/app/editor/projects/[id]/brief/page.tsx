import type { Metadata } from "next";
import { Suspense } from "react";

import { EmptyState } from "@/components/empty-state";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { WorkspaceEmptyState } from "@/components/workspace/empty-state";
import { SectionLoading } from "@/components/workspace/section-loading";
import { EditorConfirmationPanel } from "@/features/confirmation/components/editor-panel";
import { BriefField } from "@/features/workspace/components/project-sections";
import { editorProjectId, loadEditorWork } from "@/features/workspace/project-data";
import { editorProjectHref } from "@/features/workspace/sections";

export const metadata: Metadata = { title: "Brief · Project · Editor · EDITSTATION" };

// Brief section (UX-2): the start checklist (interpretation, confirming the brief, Start work:
// the confirmation panel, unchanged) and the full brief once the studio has confirmed you.
export default function EditorProjectBriefPage({
  params,
}: PageProps<"/editor/projects/[id]/brief">) {
  return (
    <Suspense fallback={<SectionLoading />}>
      <BriefContent params={params} />
    </Suspense>
  );
}

async function BriefContent({ params }: { params: Promise<{ id: string }> }) {
  const id = await editorProjectId(params);
  const { detail, working, confirmation } = await loadEditorWork(id);
  const { project: p, brief } = detail;

  if (!working) {
    return (
      <WorkspaceEmptyState
        title="The full brief is shared once you are confirmed"
        action={{ href: editorProjectHref(p.id), label: "Open the overview" }}
      >
        The Overview has the short summary and deliverables.
      </WorkspaceEmptyState>
    );
  }

  return (
    <>
      {confirmation ? (
        <EditorConfirmationPanel
          projectId={p.id}
          assignmentId={working.id}
          assignmentStatus={working.status as "confirmed" | "in_progress"}
          paused={p.status === "on_hold"}
          deadline={p.deadline}
          deliverables={detail.deliverables.map((d) => ({ id: d.id, name: d.name }))}
          agreedAmount={working.agreedAmount}
          agreedCurrency={working.agreedCurrency}
          data={confirmation}
        />
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Brief</CardTitle>
          <CardDescription>Version {p.current_brief_version}.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          {brief ? (
            <>
              <BriefField label="Instructions" value={brief.instructions} />
              <BriefField label="Desired outcome" value={brief.desired_outcome} />
              <BriefField label="Audience" value={brief.audience} />
              <BriefField label="Core message" value={brief.core_message} />
              <BriefField label="Brand constraints" value={brief.brand_constraints} />
              <BriefField label="Must include" value={brief.mandatory_content} />
              <BriefField label="Must avoid" value={brief.prohibited_content} />
            </>
          ) : (
            <EmptyState title="The brief is not available">
              Ask the studio if this looks wrong.
            </EmptyState>
          )}
        </CardContent>
      </Card>
    </>
  );
}
