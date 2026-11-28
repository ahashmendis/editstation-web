import { Suspense } from "react";

import { PageHeader } from "@/components/workspace/page-header";
import { SectionNav } from "@/components/workspace/section-nav";
import { HeaderLoading } from "@/components/workspace/section-loading";
import {
  ClientNextStepButton,
  ClientStatusChip,
  ClientStepChip,
} from "@/features/client-area/components/client-ui";
import { clientNextStep } from "@/features/client-area/next-step";
import { clientProjectId, requireClientProject } from "@/features/client-area/project-data";
import { CLIENT_PROJECT_SECTIONS, clientProjectHref } from "@/features/client-area/sections";

// The client project workspace (UX-3): a persistent header (title, client-facing status, what
// happens next and at most one button) and route-based section tabs; each section is its own page.
// Everything comes from client_get_project (the client-safe projection): never the editor, editor
// pay, internal notes, raw statuses or a deadline. The header reads per request inside <Suspense>
// (cacheComponents); the client layout above gates the area and the database function re-checks
// the membership on every call.
export default function ClientProjectLayout({
  children,
  params,
}: LayoutProps<"/client/projects/[id]">) {
  return (
    <main className="mx-auto grid w-full max-w-4xl min-w-0 gap-6 px-4 py-10">
      <Suspense fallback={<HeaderLoading />}>
        <WorkspaceHeader params={params} />
      </Suspense>
      {children}
    </main>
  );
}

async function WorkspaceHeader({ params }: { params: Promise<{ id: string }> }) {
  const id = await clientProjectId(params);
  const project = await requireClientProject(id);
  const step = clientNextStep({
    projectId: project.id,
    clientStatus: project.client_status,
    milestones: project.milestones,
  });

  return (
    <PageHeader
      title={project.title}
      breadcrumbs={[
        { label: "Overview", href: "/client" },
        { label: "My projects", href: "/client/projects" },
        { label: project.title },
      ]}
      back={{ href: "/client/projects", label: "My projects" }}
      chips={
        <>
          <ClientStatusChip status={project.client_status} />
          <ClientStepChip by={step.by} />
        </>
      }
      primaryAction={
        <div className="grid w-full gap-1 sm:w-auto sm:max-w-xs sm:justify-items-end">
          <span className="text-muted-foreground text-xs font-medium">What happens next</span>
          <p className="text-sm sm:text-right" data-testid="client-next-step">
            {step.text}
          </p>
          <ClientNextStepButton step={step} className="w-full sm:w-auto" />
        </div>
      }
    >
      <SectionNav
        label="Project sections"
        items={CLIENT_PROJECT_SECTIONS.map((s) => ({
          href: clientProjectHref(project.id, s.value),
          label: s.label,
          exact: s.value === "overview",
        }))}
      />
    </PageHeader>
  );
}
