import type { Metadata } from "next";
import { Suspense } from "react";

import { Loading } from "@/components/auth-shell";
import { SignOutButton } from "@/components/sign-out-button";
import { StatusPill } from "@/components/status-pill";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { WorkspaceEmptyState } from "@/components/workspace/empty-state";
import { PageHeader } from "@/components/workspace/page-header";
import { RowCard } from "@/components/workspace/row-card";
import { formatDateTime } from "@/features/applications/components/status-badge";
import { PaymentStatusPill } from "@/features/payments/components/payment-status-pill";
import { OUTCOME_LABEL, OUTCOME_TONE } from "@/features/submissions/constants";
import { StageChip, StepOwnerChip } from "@/features/workspace/components/editor-step";
import { FilterChips, Pager, SearchSortForm } from "@/features/workspace/components/workspace-ui";
import {
  PROJECT_LIST_FILTERS,
  PROJECT_SORTS,
  paginate,
  parseProjectListParams,
  queryProjectRows,
  shortRef,
} from "@/features/workspace/model";
import { getEditorWorkspace, TRUNCATED_NOTICE } from "@/features/workspace/queries";
import { editorProjectHref } from "@/features/workspace/sections";
import { withNextSteps, type RowWithStep } from "@/features/workspace/step-data";
import { requireActiveEditor } from "@/lib/auth/access";

export const metadata: Metadata = { title: "My projects · EDITSTATION" };

const PAGE_SIZE = 20;
const BASE = "/editor/projects";

export default function EditorProjectsPage({ searchParams }: PageProps<"/editor/projects">) {
  return (
    <Suspense fallback={<Loading />}>
      <ProjectsContent searchParams={searchParams} />
    </Suspense>
  );
}

// Each row is one whole-row target to the project, with its stage, who moves next, the deadline
// and the next step (editorNextStep) in words.
function ProjectItem({ row }: { row: RowWithStep }) {
  const step = row.nextStep;
  return (
    <li>
      <RowCard
        href={editorProjectHref(row.id)}
        title={row.title}
        meta={<span className="font-mono">Ref {shortRef(row.id)}</span>}
        chips={
          <>
            <StageChip stage={row.stage} />
            <StepOwnerChip by={step.by} />
          </>
        }
        actionLabel="Open project"
      >
        <p>
          <span className="text-muted-foreground">Next step: </span>
          <span className="font-medium">{step.label}</span>
          <span className="text-muted-foreground"> · {step.detail}</span>
        </p>
        {row.queueStep.key !== step.key ? (
          <p>
            <span className="text-muted-foreground">Then: </span>
            <span className="font-medium">{row.queueStep.label}</span>
            <span className="text-muted-foreground"> · {row.queueStep.detail}</span>
          </p>
        ) : null}
        <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
          <div>
            <dt className="text-muted-foreground">Deadline</dt>
            <dd className="tabular-nums">
              {row.deadline ?? "Not set"}
              {row.deadline && !row.deadlineConfirmed ? (
                <span className="text-muted-foreground"> (planned, not confirmed)</span>
              ) : null}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Last activity</dt>
            <dd className="tabular-nums">{formatDateTime(row.lastActivity)}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Latest submission</dt>
            <dd className="flex flex-wrap items-center gap-2">
              {row.latestSubmission ? (
                <>
                  <span>Version {row.latestSubmission.version}</span>
                  {row.latestSubmission.outcome ? (
                    <StatusPill tone={OUTCOME_TONE[row.latestSubmission.outcome]}>
                      {OUTCOME_LABEL[row.latestSubmission.outcome]}
                    </StatusPill>
                  ) : (
                    <StatusPill tone="info">Waiting for review</StatusPill>
                  )}
                </>
              ) : (
                <span className="text-muted-foreground">None yet</span>
              )}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Change requests</dt>
            <dd className="tabular-nums">{row.revisionCount}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-muted-foreground">Your pay</dt>
            <dd className="flex flex-wrap items-center gap-2">
              {row.payment ? (
                <>
                  <span>{row.payment.label}</span>
                  <PaymentStatusPill status={row.payment.status} kind="assignment" />
                </>
              ) : (
                <span className="text-muted-foreground">No pay milestones yet</span>
              )}
            </dd>
          </div>
        </dl>
      </RowCard>
    </li>
  );
}

async function ProjectsContent({
  searchParams,
}: {
  searchParams: PageProps<"/editor/projects">["searchParams"];
}) {
  await requireActiveEditor();
  const params = parseProjectListParams(await searchParams);
  let data: { rows: RowWithStep[]; truncated: boolean } | null = null;
  try {
    const workspace = await getEditorWorkspace();
    data = { rows: (await withNextSteps(workspace)).rows, truncated: workspace.truncated };
  } catch {
    data = null;
  }

  return (
    <main className="mx-auto grid w-full max-w-4xl min-w-0 gap-6 px-4 py-10">
      <PageHeader
        title="My projects"
        subtitle="Projects you have been offered or are working on."
        secondaryActions={<SignOutButton />}
      />
      {data === null ? (
        <Alert variant="destructive" role="alert">
          <AlertDescription>
            Your projects could not be loaded. Reload the page to try again.
          </AlertDescription>
        </Alert>
      ) : (
        <ProjectResults data={data} params={params} />
      )}
    </main>
  );
}

function ProjectResults({
  data,
  params,
}: {
  data: { rows: RowWithStep[]; truncated: boolean };
  params: ReturnType<typeof parseProjectListParams>;
}) {
  const shown = queryProjectRows(data.rows, params);
  const page = paginate(shown, params.page, PAGE_SIZE);
  const filter = params.filter === "all" ? null : params.filter;
  const q = params.q || null;
  const sort = params.sort === "activity" ? null : params.sort;

  return (
    <>
      <FilterChips
        label="Filter by status"
        basePath={BASE}
        param="filter"
        options={PROJECT_LIST_FILTERS}
        current={params.filter}
        params={{ q, sort }}
      />
      <SearchSortForm
        action={BASE}
        q={params.q}
        sort={params.sort}
        sorts={PROJECT_SORTS}
        hidden={{ filter }}
      />
      {data.truncated ? <p className="text-muted-foreground text-sm">{TRUNCATED_NOTICE}</p> : null}
      {data.rows.length === 0 ? (
        <WorkspaceEmptyState
          title="No projects yet"
          action={{ href: "/editor/opportunities", label: "See open opportunities" }}
        >
          When the studio sends you an offer, the project shows up here.
        </WorkspaceEmptyState>
      ) : page.total === 0 ? (
        <WorkspaceEmptyState
          title="No projects match"
          action={{ href: BASE, label: "Clear filters" }}
        >
          Try another status or search.
        </WorkspaceEmptyState>
      ) : (
        <>
          <p className="text-muted-foreground text-sm" aria-live="polite">
            {page.total} project{page.total === 1 ? "" : "s"}
          </p>
          <ul className="grid gap-3" aria-label="Projects">
            {page.items.map((row) => (
              <ProjectItem key={row.id} row={row} />
            ))}
          </ul>
        </>
      )}
      <Pager
        basePath={BASE}
        page={page.page}
        pageCount={page.pageCount}
        params={{ filter, q, sort }}
      />
    </>
  );
}
