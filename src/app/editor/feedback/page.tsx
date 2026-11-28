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
import {
  REVISION_STATUS_LABEL,
  REVISION_STATUS_TONE,
  REVISION_TYPE_LABEL,
} from "@/features/submissions/constants";
import { FilterChips, Pager } from "@/features/workspace/components/workspace-ui";
import {
  FEEDBACK_FILTERS,
  feedbackGroupOf,
  paginate,
  parseFeedbackParams,
} from "@/features/workspace/model";
import {
  getEditorWorkspace,
  TRUNCATED_NOTICE,
  type EditorWorkspace,
} from "@/features/workspace/queries";
import { editorProjectHref } from "@/features/workspace/sections";
import { requireActiveEditor } from "@/lib/auth/access";

export const metadata: Metadata = { title: "Feedback and revisions · EDITSTATION" };

const PAGE_SIZE = 20;
const BASE = "/editor/feedback";

export default function EditorFeedbackPage({ searchParams }: PageProps<"/editor/feedback">) {
  return (
    <Suspense fallback={<Loading />}>
      <FeedbackContent searchParams={searchParams} />
    </Suspense>
  );
}

async function FeedbackContent({
  searchParams,
}: {
  searchParams: PageProps<"/editor/feedback">["searchParams"];
}) {
  await requireActiveEditor();
  const params = parseFeedbackParams(await searchParams);
  let data: EditorWorkspace | null = null;
  try {
    data = await getEditorWorkspace();
  } catch {
    data = null;
  }

  return (
    <main className="mx-auto grid w-full max-w-4xl min-w-0 gap-6 px-4 py-10">
      <PageHeader
        title="Feedback and revisions"
        subtitle="Change requests from the studio across your projects."
        secondaryActions={<SignOutButton />}
      />
      {data === null ? (
        <Alert variant="destructive" role="alert">
          <AlertDescription>
            Change requests could not be loaded. Reload the page to try again.
          </AlertDescription>
        </Alert>
      ) : (
        <FeedbackList data={data} params={params} />
      )}
    </main>
  );
}

// Each request is one whole-row target to the project's Feedback & revisions section, where the
// Acknowledge / Start buttons are.
function FeedbackList({
  data,
  params,
}: {
  data: EditorWorkspace;
  params: ReturnType<typeof parseFeedbackParams>;
}) {
  const versionOf = new Map(data.submissions.map((s) => [s.id, s.version]));
  const shown =
    params.status === "all"
      ? data.revisions
      : data.revisions.filter((r) => feedbackGroupOf(r.status) === params.status);
  const page = paginate(shown, params.page, PAGE_SIZE);
  const status = params.status === "all" ? null : params.status;

  return (
    <>
      <FilterChips
        label="Filter by status"
        basePath={BASE}
        param="status"
        options={FEEDBACK_FILTERS}
        current={params.status}
      />
      {data.truncated ? <p className="text-muted-foreground text-sm">{TRUNCATED_NOTICE}</p> : null}
      {data.revisions.length === 0 ? (
        <WorkspaceEmptyState
          title="No change requests"
          action={{ href: "/editor/projects", label: "Open my projects" }}
        >
          When the studio asks for changes to a submission, the request shows up here.
        </WorkspaceEmptyState>
      ) : page.total === 0 ? (
        <WorkspaceEmptyState
          title="Nothing in this view"
          action={{ href: BASE, label: "Show all" }}
        >
          No change requests have this status.
        </WorkspaceEmptyState>
      ) : (
        <ul className="grid gap-3" aria-label="Change requests">
          {page.items.map((r) => {
            const version = versionOf.get(r.submissionId);
            return (
              <li key={r.id}>
                <RowCard
                  href={editorProjectHref(r.projectId, "feedback")}
                  title={data.titles.get(r.projectId) ?? "Project"}
                  meta={[
                    REVISION_TYPE_LABEL[r.type],
                    r.roundNumber ? `round ${r.roundNumber}` : null,
                    version ? `on version ${version}` : null,
                    `requested ${formatDateTime(r.createdAt)}`,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                  chips={
                    <StatusPill tone={REVISION_STATUS_TONE[r.status]}>
                      {REVISION_STATUS_LABEL[r.status]}
                    </StatusPill>
                  }
                  actionLabel="Open project"
                >
                  <p className="break-words whitespace-pre-wrap">{r.reason}</p>
                </RowCard>
              </li>
            );
          })}
        </ul>
      )}
      <Pager basePath={BASE} page={page.page} pageCount={page.pageCount} params={{ status }} />
    </>
  );
}
