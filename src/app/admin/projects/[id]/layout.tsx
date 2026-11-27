import { notFound } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";

import { ActionBanner } from "@/components/workspace/action-banner";
import { PageHeader } from "@/components/workspace/page-header";
import { SectionNav } from "@/components/workspace/section-nav";
import { HeaderLoading } from "@/components/workspace/section-loading";
import { StatusChip } from "@/components/workspace/status-chip";
import { NextStepButton } from "@/features/projects/components/next-step-button";
import {
  ProjectStatusChip,
  WaitingOnChip,
} from "@/features/projects/components/project-status-chip";
import {
  BRIEF_TYPE_LABEL,
  type BriefType,
  type ProjectStatus,
} from "@/features/projects/constants";
import { nextStep } from "@/features/projects/next-step";
import { getNextStepFacts, getProjectHeader } from "@/features/projects/queries";
import { PROJECT_SECTIONS, projectSectionHref } from "@/features/projects/sections";
import { requireAdmin } from "@/lib/auth/access";

// The admin project workspace (UX-1): a persistent header (title, status, the next step) and
// route-based section tabs; each section is its own page. The header reads per request inside
// <Suspense> (cacheComponents); the admin layout above already gates the area, and every page
// and the database authorise again.
export default function ProjectWorkspaceLayout({
  children,
  params,
}: LayoutProps<"/admin/projects/[id]">) {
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
  await requireAdmin();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const project = await getProjectHeader(id);
  if (!project) notFound();
  const facts = (await getNextStepFacts([project])).get(project.id)!;
  const step = nextStep(facts);
  const status = project.status as ProjectStatus;

  return (
    <PageHeader
      title={project.title}
      subtitle={`${BRIEF_TYPE_LABEL[project.brief_type as BriefType]} · brief version ${project.current_brief_version}${project.deadline ? ` · deadline ${project.deadline}` : ""}`}
      breadcrumbs={[
        { label: "Admin", href: "/admin" },
        { label: "Projects", href: "/admin/projects" },
        { label: project.title },
      ]}
      back={{ href: "/admin/projects", label: "All projects" }}
      chips={
        <>
          <ProjectStatusChip status={status} />
          {project.archived_at ? <StatusChip tone="neutral">Archived</StatusChip> : null}
          <WaitingOnChip waitingOn={step.waitingOn} />
        </>
      }
      primaryAction={
        <div className="grid w-full gap-1 sm:w-auto sm:justify-items-end">
          <span className="text-muted-foreground text-xs font-medium">Next step</span>
          <NextStepButton projectId={project.id} step={step} className="w-full sm:w-auto" />
        </div>
      }
    >
      <SectionNav
        label="Project sections"
        items={PROJECT_SECTIONS.map((s) => ({
          href: projectSectionHref(project.id, s.value),
          label: s.label,
          exact: s.value === "overview",
        }))}
      />
    </PageHeader>
  );
}
