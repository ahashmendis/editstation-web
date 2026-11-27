import { ArrowRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { Loading } from "@/components/auth-shell";
import { buttonVariants } from "@/components/ui/button";
import { WorkspaceEmptyState } from "@/components/workspace/empty-state";
import { PageHeader } from "@/components/workspace/page-header";
import { StatusChip } from "@/components/workspace/status-chip";
import { formatDateTime } from "@/features/applications/components/status-badge";
import {
  ProjectStatusChip,
  WaitingOnChip,
} from "@/features/projects/components/project-status-chip";
import {
  BRIEF_TYPE_LABEL,
  PROJECT_FILTERS,
  type BriefType,
  type ProjectFilter,
  type ProjectStatus,
} from "@/features/projects/constants";
import { nextStep } from "@/features/projects/next-step";
import { getNextStepFacts, listProjects } from "@/features/projects/queries";
import { projectSectionHref } from "@/features/projects/sections";
import { FilterChips } from "@/features/workspace/components/workspace-ui";
import { requireAdmin } from "@/lib/auth/access";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Projects · Admin · EDITSTATION" };

export default function ProjectsPage({ searchParams }: PageProps<"/admin/projects">) {
  return (
    <Suspense fallback={<Loading />}>
      <ProjectsContent searchParams={searchParams} />
    </Suspense>
  );
}

async function ProjectsContent({
  searchParams,
}: {
  searchParams: PageProps<"/admin/projects">["searchParams"];
}) {
  await requireAdmin();
  const params = await searchParams;
  const requested = typeof params.filter === "string" ? params.filter : "active";
  const filter = PROJECT_FILTERS.some((f) => f.value === requested)
    ? (requested as ProjectFilter)
    : "active";
  const rows = await listProjects(filter);
  const facts = await getNextStepFacts(rows);

  return (
    <main className="mx-auto grid w-full max-w-4xl min-w-0 gap-6 px-4 py-10">
      <PageHeader
        title="Projects"
        subtitle="Create a project from a confirmed inquiry, or start one by hand."
        breadcrumbs={[{ label: "Admin", href: "/admin" }, { label: "Projects" }]}
        primaryAction={
          <Link
            href="/admin/projects/new"
            className={cn(buttonVariants({ size: "lg" }), "min-h-11 w-full px-4 sm:w-auto")}
          >
            New project
          </Link>
        }
      />
      <FilterChips
        label="Filter projects"
        basePath="/admin/projects"
        param="filter"
        options={PROJECT_FILTERS}
        current={filter}
      />
      {rows.length === 0 ? (
        <WorkspaceEmptyState
          title="No projects in this view"
          action={{ href: "/admin/projects/new", label: "New project" }}
        >
          Try another filter, or create a project.
        </WorkspaceEmptyState>
      ) : (
        <ul className="grid gap-3" aria-label="Projects">
          {rows.map((row) => {
            const step = nextStep(facts.get(row.id)!);
            return (
              <li key={row.id}>
                <Link
                  href={projectSectionHref(row.id)}
                  className="bg-card text-card-foreground hover:bg-muted/50 focus-visible:ring-ring group grid min-w-0 gap-3 rounded-xl border p-4 transition-colors focus-visible:ring-2 focus-visible:outline-none"
                >
                  <div className="flex min-w-0 items-start justify-between gap-2">
                    <div className="grid min-w-0 flex-1 gap-0.5">
                      <span className="font-medium break-words underline-offset-4 group-hover:underline">
                        {row.title}
                      </span>
                      <span className="text-muted-foreground text-xs">
                        {BRIEF_TYPE_LABEL[row.brief_type as BriefType]} · brief v
                        {row.current_brief_version}
                        {row.deadline ? ` · deadline ${row.deadline}` : ""} · updated{" "}
                        {formatDateTime(row.updated_at)}
                      </span>
                    </div>
                    <ArrowRight
                      aria-hidden
                      className="text-muted-foreground mt-1 size-4 shrink-0 transition-transform group-hover:translate-x-0.5"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <ProjectStatusChip status={row.status as ProjectStatus} />
                    {row.archived_at ? <StatusChip tone="neutral">Archived</StatusChip> : null}
                    <WaitingOnChip waitingOn={step.waitingOn} />
                  </div>
                  <p className="text-sm">
                    <span className="text-muted-foreground">Next step: </span>
                    <span className="font-medium">{step.label}</span>
                  </p>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </main>
  );
}
