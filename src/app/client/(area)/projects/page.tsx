import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { Loading } from "@/components/auth-shell";
import { buttonVariants } from "@/components/ui/button";
import { WorkspaceEmptyState } from "@/components/workspace/empty-state";
import { PageHeader } from "@/components/workspace/page-header";
import { RowCard } from "@/components/workspace/row-card";
import { formatDateTime } from "@/features/applications/components/status-badge";
import { ClientStatusChip, ClientStepChip } from "@/features/client-area/components/client-ui";
import { splitProjects } from "@/features/client-area/dashboard";
import { clientNextStep } from "@/features/client-area/next-step";
import { getClientPaymentInfo, listClientProjects } from "@/features/client-area/queries";
import { CLIENT_NEW_PROJECT_HREF, clientProjectHref } from "@/features/client-area/sections";
import { requireClient } from "@/lib/auth/access";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "My projects · Client · EDITSTATION" };

export default function ClientProjectsPage() {
  return (
    <Suspense fallback={<Loading />}>
      <ProjectsList />
    </Suspense>
  );
}

type Row = Awaited<ReturnType<typeof listClientProjects>>[number];

async function ProjectsList() {
  await requireClient();
  const [projects, payments] = await Promise.all([listClientProjects(), getClientPaymentInfo()]);
  const milestonesOf = new Map(payments.projects.map((p) => [p.project_id, p.milestones]));
  const { inProgress, finished } = splitProjects(projects);

  const row = (p: Row) => {
    const step = clientNextStep({
      projectId: p.id,
      clientStatus: p.client_status,
      milestones: milestonesOf.get(p.id) ?? [],
    });
    return (
      <li key={p.id}>
        <RowCard
          href={clientProjectHref(p.id)}
          title={p.title}
          meta={
            p.last_update_at ? `Last update ${formatDateTime(p.last_update_at)}` : "No updates yet"
          }
          chips={
            <>
              <ClientStatusChip status={p.client_status} />
              <ClientStepChip by={step.by} />
            </>
          }
          actionLabel="Open project"
        >
          <p className="text-muted-foreground">{step.text}</p>
        </RowCard>
      </li>
    );
  };

  return (
    <main className="mx-auto grid w-full max-w-4xl min-w-0 gap-8 px-4 py-10">
      <PageHeader
        title="My projects"
        subtitle="Every project you have with the studio."
        breadcrumbs={[{ label: "Overview", href: "/client" }, { label: "My projects" }]}
        primaryAction={
          <Link
            href={CLIENT_NEW_PROJECT_HREF}
            className={cn(buttonVariants(), "min-h-11 w-full sm:min-h-9 sm:w-auto")}
          >
            New project
          </Link>
        }
        secondaryActions={
          <Link
            href="/client/requests"
            className={cn(
              buttonVariants({ variant: "outline" }),
              "min-h-11 w-full sm:min-h-9 sm:w-auto",
            )}
          >
            My requests
          </Link>
        }
      />

      {projects.length === 0 ? (
        <WorkspaceEmptyState
          title="No projects yet"
          action={{ href: "/client/requests", label: "See my requests" }}
        >
          Projects the studio is working on for you appear here, with their status and updates.
          Requests you sent are under My requests until they become projects.
        </WorkspaceEmptyState>
      ) : (
        <>
          <section aria-labelledby="in-progress" className="grid gap-3">
            <h2 id="in-progress" className="text-lg font-semibold">
              In progress ({inProgress.length})
            </h2>
            {inProgress.length === 0 ? (
              <p className="text-muted-foreground text-sm">No projects in progress right now.</p>
            ) : (
              <ul className="grid gap-3">{inProgress.map(row)}</ul>
            )}
          </section>
          {finished.length > 0 ? (
            <section aria-labelledby="finished" className="grid gap-3">
              <h2 id="finished" className="text-lg font-semibold">
                Finished ({finished.length})
              </h2>
              <ul className="grid gap-3">{finished.map(row)}</ul>
            </section>
          ) : null}
        </>
      )}
    </main>
  );
}
