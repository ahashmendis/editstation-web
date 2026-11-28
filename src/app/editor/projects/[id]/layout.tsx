import { Suspense } from "react";

import { ActionBanner } from "@/components/workspace/action-banner";
import { PageHeader } from "@/components/workspace/page-header";
import { SectionNav } from "@/components/workspace/section-nav";
import { HeaderLoading } from "@/components/workspace/section-loading";
import { BRIEF_TYPE_LABEL, type BriefType } from "@/features/projects/constants";
import {
  EditorNextStepButton,
  StageChip,
  StepOwnerChip,
} from "@/features/workspace/components/editor-step";
import { deriveStage, shortRef } from "@/features/workspace/model";
import { editorProjectId, loadEditorWork, workNextStep } from "@/features/workspace/project-data";
import { EDITOR_PROJECT_SECTIONS, editorProjectHref } from "@/features/workspace/sections";

// The editor project workspace (UX-2): a persistent header (title, stage, who moves next, the next
// step) and route-based section tabs; each section is its own page. The header reads per request
// inside <Suspense> (cacheComponents); the editor layout above already gates the area, and every
// page and the database (RLS) authorise again.
export default function EditorProjectLayout({
  children,
  params,
}: LayoutProps<"/editor/projects/[id]">) {
  return (
    <main className="mx-auto grid w-full max-w-4xl min-w-0 gap-6 px-4 py-10">
      <Suspense fallback={<HeaderLoading />}>
        <WorkspaceHeader params={params} />
      </Suspense>
      <ActionBanner />
      {children}
    </main>
  );
}

async function WorkspaceHeader({ params }: { params: Promise<{ id: string }> }) {
  const id = await editorProjectId(params);
  const work = await loadEditorWork(id);
  const { detail } = work;
  const p = detail.project;
  const step = workNextStep(work);
  const assignment = work.working ?? detail.current;
  const stage = assignment ? deriveStage(p.status, assignment.status) : null;

  return (
    <PageHeader
      title={p.title}
      subtitle={[
        BRIEF_TYPE_LABEL[p.brief_type as BriefType],
        detail.serviceLabel,
        `Ref ${shortRef(p.id)}`,
      ]
        .filter(Boolean)
        .join(" · ")}
      breadcrumbs={[
        { label: "Editor", href: "/editor" },
        { label: "My projects", href: "/editor/projects" },
        { label: p.title },
      ]}
      back={{ href: "/editor/projects", label: "My projects" }}
      chips={
        <>
          <StageChip stage={stage} />
          <StepOwnerChip by={step.by} />
        </>
      }
      primaryAction={
        <div className="grid w-full gap-1 sm:w-auto sm:max-w-xs sm:justify-items-end">
          <span className="text-muted-foreground text-xs font-medium">Next step</span>
          <EditorNextStepButton projectId={p.id} step={step} className="w-full sm:w-auto" />
          <p className="text-muted-foreground text-xs sm:text-right">{step.detail}</p>
        </div>
      }
    >
      <SectionNav
        label="Project sections"
        items={EDITOR_PROJECT_SECTIONS.map((s) => ({
          href: editorProjectHref(p.id, s.value),
          label: s.label,
          exact: s.value === "overview",
        }))}
      />
    </PageHeader>
  );
}
