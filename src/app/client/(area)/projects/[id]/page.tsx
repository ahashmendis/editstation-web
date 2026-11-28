import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { WorkspaceEmptyState } from "@/components/workspace/empty-state";
import { SectionLoading } from "@/components/workspace/section-loading";
import { formatDateTime } from "@/features/applications/components/status-badge";
import { clientStatus, deliverableDetails, isPaymentDue } from "@/features/client-area/constants";
import { ClientStatusChip } from "@/features/client-area/components/client-ui";
import { clientProjectId, requireClientProject } from "@/features/client-area/project-data";
import { clientProjectHref } from "@/features/client-area/sections";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Project · Client · EDITSTATION" };

// Overview section (UX-3): what is happening (status in plain words), the latest update, the
// deliverables and a short payments summary. The full timeline and the payments have their own
// sections.
export default function ClientProjectOverviewPage({ params }: PageProps<"/client/projects/[id]">) {
  return (
    <Suspense fallback={<SectionLoading />}>
      <Overview params={params} />
    </Suspense>
  );
}

const outline = cn(buttonVariants({ variant: "outline" }), "min-h-11 w-full sm:min-h-9 sm:w-fit");

async function Overview({ params }: { params: PageProps<"/client/projects/[id]">["params"] }) {
  const id = await clientProjectId(params);
  const project = await requireClientProject(id);
  const status = clientStatus(project.client_status);
  const latest = project.updates[0];
  const waiting = project.milestones.filter((m) => isPaymentDue(m.payment_status)).length;

  return (
    <>
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center gap-3">
            <CardTitle>What is happening</CardTitle>
            <ClientStatusChip status={project.client_status} />
          </div>
          <CardDescription>{status.hint}</CardDescription>
        </CardHeader>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Latest update</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4">
          {latest ? (
            <>
              <div className="border-l-2 pl-3">
                <p className="text-muted-foreground text-xs tabular-nums">
                  {formatDateTime(latest.published_at)}
                </p>
                <p className="text-sm break-words whitespace-pre-wrap">{latest.body}</p>
              </div>
              <Link href={clientProjectHref(project.id, "updates")} className={outline}>
                {project.updates.length > 1
                  ? `See all ${project.updates.length} updates`
                  : "See updates"}
              </Link>
            </>
          ) : (
            <WorkspaceEmptyState title="No updates yet">
              The studio posts progress notes here as the project moves along.
            </WorkspaceEmptyState>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Deliverables</CardTitle>
        </CardHeader>
        <CardContent>
          {project.deliverables.length === 0 ? (
            <WorkspaceEmptyState title="No deliverables listed yet">
              The studio adds the videos you will receive once the project is planned.
            </WorkspaceEmptyState>
          ) : (
            <ul className="divide-y">
              {project.deliverables.map((d, i) => (
                <li key={`${d.name}-${i}`} className="grid gap-0.5 py-3">
                  <span className="text-sm font-medium break-words">{d.name}</span>
                  {deliverableDetails(d) ? (
                    <span className="text-muted-foreground text-xs">{deliverableDetails(d)}</span>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Payments</CardTitle>
          <CardDescription>
            {project.milestones.length === 0
              ? "Payments appear once the studio has agreed the terms with you."
              : project.client_status === "cancelled"
                ? "This project was cancelled. The studio will confirm any payment details with you."
                : waiting > 0
                  ? `${waiting === 1 ? "1 payment is" : `${waiting} payments are`} waiting for you.`
                  : `${project.milestones.length === 1 ? "1 payment" : `${project.milestones.length} payments`} scheduled. Nothing to pay right now.`}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Link href={clientProjectHref(project.id, "payments")} className={outline}>
            See payments
          </Link>
        </CardContent>
      </Card>
    </>
  );
}
