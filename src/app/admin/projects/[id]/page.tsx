import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { EmptyState } from "@/components/empty-state";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ActivityList } from "@/components/workspace/activity-list";
import { ConfirmDialog } from "@/components/workspace/confirm-dialog";
import { SectionLoading } from "@/components/workspace/section-loading";
import { formatMoney } from "@/features/access/constants";
import { AdminActionForm } from "@/features/applications/components/admin-action-form";
import { formatDateTime } from "@/features/applications/components/status-badge";
import { archiveProjectAction, setProjectStatusAction } from "@/features/projects/admin-actions";
import { DetailsSheet } from "@/features/projects/components/details-sheet";
import { NextStepButton } from "@/features/projects/components/next-step-button";
import {
  EditDetailsForm,
  type DetailsDefaults,
} from "@/features/projects/components/project-forms";
import {
  ProjectStatusChip,
  WaitingOnChip,
} from "@/features/projects/components/project-status-chip";
import {
  activityLabel,
  allowedStatusActions,
  type BriefType,
  type ProjectStatus,
} from "@/features/projects/constants";
import { nextStep } from "@/features/projects/next-step";
import {
  getClientOption,
  getNextStepFacts,
  getProjectFormOptions,
} from "@/features/projects/queries";
import {
  PROJECT_SECTION_LABEL,
  projectSectionForAction,
  projectSectionHref,
} from "@/features/projects/sections";
import { projectFlags } from "@/features/projects/workspace";
import { requireProjectDetail, workspaceProjectId } from "@/features/projects/workspace-data";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Project overview · Admin · EDITSTATION" };

// Overview of the admin project workspace (UX-1): status and status changes, the next step, key
// details (edited in a side panel) and the latest activity. Kept at /admin/projects/<id> so
// every existing link still lands here.
export default function ProjectOverviewPage({ params }: PageProps<"/admin/projects/[id]">) {
  return (
    <Suspense fallback={<SectionLoading />}>
      <OverviewContent params={params} />
    </Suspense>
  );
}

const str = (value: string | number | null | undefined) =>
  value === null || value === undefined ? "" : String(value);

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid min-w-0 gap-0.5">
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className="break-words">{children}</dd>
    </div>
  );
}

async function OverviewContent({ params }: { params: Promise<{ id: string }> }) {
  const id = await workspaceProjectId(params);
  const detail = await requireProjectDetail(id);
  const { project: p, internal, activity } = detail;
  const [options, factsById] = await Promise.all([getProjectFormOptions(), getNextStepFacts([p])]);
  const step = nextStep(factsById.get(p.id)!);
  const { status, archived, locked, opened } = projectFlags(p);
  const briefType = p.brief_type as BriefType;
  const actions = locked
    ? []
    : allowedStatusActions(status, (p.status_before_hold as ProjectStatus | null) ?? null);

  const details: DetailsDefaults = {
    title: p.title,
    briefType,
    serviceTypeCode: p.service_type_code ?? "",
    summary: str(p.summary),
    deadline: str(p.deadline),
    requiresInterpretation:
      p.requires_interpretation === null ? "" : p.requires_interpretation ? "yes" : "no",
    proposedAmount: str(p.proposed_amount),
    proposedCurrency: str(p.proposed_currency) || "LKR",
    revisionAllowance: str(p.revision_allowance),
    clientId: str(internal?.client_id),
    clientPrice: str(internal?.client_price),
    clientPriceCurrency: str(internal?.client_price_currency) || "LKR",
    internalNotes: str(internal?.internal_notes),
  };

  // The client may be archived or merged and so missing from the option list; keep it selectable.
  const clients = [...options.clients];
  if (internal?.client_id && !clients.some((c) => c.id === internal.client_id)) {
    const current = await getClientOption(internal.client_id);
    if (current) clients.push(current);
  }
  const client = clients.find((c) => c.id === internal?.client_id) ?? null;
  const service = options.services.find((s) => s.code === p.service_type_code) ?? null;
  const recent = activity.slice(0, 6);

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Next step</CardTitle>
          <CardDescription>{step.detail}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-3">
          <NextStepButton projectId={p.id} step={step} />
          <WaitingOnChip waitingOn={step.waitingOn} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center gap-3">
            <CardTitle>Status</CardTitle>
            <ProjectStatusChip status={status} />
            {archived ? <span className="text-muted-foreground text-sm">Archived</span> : null}
          </div>
          <CardDescription>
            Editors only see this project after you invite them, and only the summary until you
            confirm one.
            {internal?.source_inquiry_id ? (
              <>
                {" "}
                Created from{" "}
                <Link href={`/admin/inquiries/${internal.source_inquiry_id}`} className="underline">
                  an inquiry
                </Link>
                .
              </>
            ) : null}
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          {actions.length === 0 ? (
            <p className="text-muted-foreground text-sm">
              {locked
                ? "No status changes are available for this project."
                : "No status changes are available from this stage."}
            </p>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              {actions.map((a) => (
                <AdminActionForm
                  key={a.to}
                  action={setProjectStatusAction}
                  submitLabel={a.label}
                  variant={a.destructive ? "destructive" : "default"}
                  confirm={a.confirm}
                >
                  <input type="hidden" name="projectId" value={p.id} />
                  <input type="hidden" name="status" value={a.to} />
                </AdminActionForm>
              ))}
            </div>
          )}
          <div className="border-t pt-4">
            <ConfirmDialog
              action={archiveProjectAction}
              triggerLabel={archived ? "Restore project" : "Archive project"}
              title={archived ? "Restore this project?" : "Archive this project?"}
              description={
                archived
                  ? "The project becomes editable again and returns to the project lists."
                  : "Archived projects are read-only and leave the active lists. You can restore it later."
              }
              confirmLabel={archived ? "Restore project" : "Archive project"}
              variant="outline"
            >
              <input type="hidden" name="projectId" value={p.id} />
              <input type="hidden" name="archive" value={archived ? "false" : "true"} />
            </ConfirmDialog>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <CardTitle>Key details</CardTitle>
            <DetailsSheet>
              <EditDetailsForm
                projectId={p.id}
                services={options.services}
                clients={clients}
                details={details}
                locked={locked}
                briefTypeLocked={opened}
              />
            </DetailsSheet>
          </div>
          <CardDescription>Client price and notes are admin-only.</CardDescription>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-4 text-sm sm:grid-cols-2">
            <Fact label="Type of editing">{service?.label ?? "Not set"}</Fact>
            <Fact label="Deadline">{p.deadline ?? "Not set"}</Fact>
            <Fact label="Proposed editor pay">
              {p.proposed_amount !== null
                ? formatMoney(Number(p.proposed_amount), p.proposed_currency)
                : "Not set"}
            </Fact>
            <Fact label="Client price">
              {internal?.client_price !== null && internal?.client_price !== undefined
                ? formatMoney(Number(internal.client_price), internal.client_price_currency)
                : "Not set"}
            </Fact>
            <Fact label="Client">
              {client ? `${client.name}${client.company ? ` (${client.company})` : ""}` : "Not set"}
            </Fact>
            <Fact label="Revision allowance">{str(p.revision_allowance) || "Not set"}</Fact>
          </dl>
          {p.summary ? (
            <p className="text-muted-foreground mt-4 text-sm whitespace-pre-line">{p.summary}</p>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Recent activity</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4">
          {recent.length === 0 ? (
            <EmptyState title="Nothing recorded yet" />
          ) : (
            <ActivityList
              label="Latest changes to this project"
              items={recent.map((entry) => {
                const section = projectSectionForAction(entry.action);
                return {
                  id: String(entry.id),
                  label: activityLabel(entry.action),
                  meta: `Open ${PROJECT_SECTION_LABEL[section]}`,
                  time: formatDateTime(entry.created_at),
                  href: projectSectionHref(p.id, section),
                };
              })}
            />
          )}
          <Link
            href={projectSectionHref(p.id, "activity")}
            className={cn(buttonVariants({ variant: "outline" }), "min-h-11 w-fit sm:min-h-9")}
          >
            View all activity
          </Link>
        </CardContent>
      </Card>
    </>
  );
}
