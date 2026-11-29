import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { z } from "zod";

import { Loading } from "@/components/auth-shell";
import { buttonVariants } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { WorkspaceEmptyState } from "@/components/workspace/empty-state";
import { PageHeader } from "@/components/workspace/page-header";
import { RowCard } from "@/components/workspace/row-card";
import { StatusChip } from "@/components/workspace/status-chip";
import { formatDateTime } from "@/features/applications/components/status-badge";
import { selectClassName } from "@/features/projects/components/select-class";
import { projectSectionHref } from "@/features/projects/sections";
import {
  COMMENT_STATUS_LABEL,
  COMMENT_STATUS_TONE,
  QUEUE_FILTERS,
  parseQueueFilter,
  queueStatus,
} from "@/features/review/moderation";
import { getReviewQueue } from "@/features/review/queries";
import { formatTimecode } from "@/features/review/timecode";
import { FilterChips } from "@/features/workspace/components/workspace-ui";
import { requireAdmin } from "@/lib/auth/access";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Review comments \u00b7 Admin \u00b7 EDITSTATION" };

// Moderation queue (Phase 3a): client review comments across projects, filtered by status
// (awaiting moderation first) and project. Each row opens the project's Video review page, where
// the comment is moderated. Admin only (MFA): the database function refuses everyone else.
export default function ReviewQueuePage({ searchParams }: PageProps<"/admin/reviews">) {
  return (
    <Suspense fallback={<Loading />}>
      <QueueContent searchParams={searchParams} />
    </Suspense>
  );
}

async function QueueContent({
  searchParams,
}: {
  searchParams: PageProps<"/admin/reviews">["searchParams"];
}) {
  await requireAdmin();
  const params = await searchParams;
  const filter = parseQueueFilter(params.status);
  const rawProject = Array.isArray(params.project) ? params.project[0] : params.project;
  const projectId = z.uuid().safeParse(rawProject).success ? (rawProject as string) : null;
  const status = queueStatus(filter);

  const [queue, forOptions] = await Promise.all([
    getReviewQueue({ status, projectId }),
    projectId ? getReviewQueue({ status, projectId: null }) : null,
  ]);
  const optionSource = forOptions ?? queue;
  const projects = [
    ...new Map(optionSource.items.map((i) => [i.projectId, i.projectTitle])).entries(),
  ].sort((a, b) => a[1].localeCompare(b[1]));
  const projectTitle = projectId
    ? (queue.items[0]?.projectTitle ?? projects.find(([id]) => id === projectId)?.[1] ?? null)
    : null;

  return (
    <main className="mx-auto grid w-full max-w-4xl min-w-0 gap-6 px-4 py-10">
      <PageHeader
        title="Review comments"
        subtitle="Client comments from video review links. Moderate each one on its project before anything reaches the editor."
        breadcrumbs={[{ label: "Admin", href: "/admin" }, { label: "Review comments" }]}
      />
      <FilterChips
        label="Filter by status"
        basePath="/admin/reviews"
        param="status"
        options={QUEUE_FILTERS}
        current={filter}
        params={{ project: projectId }}
      />
      {projects.length > 1 || projectId ? (
        <form
          action="/admin/reviews"
          method="get"
          className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end"
        >
          {filter !== "awaiting_admin" ? (
            <input type="hidden" name="status" value={filter} />
          ) : null}
          <div className="grid min-w-0 gap-1.5">
            <Label htmlFor="review-queue-project">Project</Label>
            <select
              id="review-queue-project"
              name="project"
              defaultValue={projectId ?? ""}
              className={selectClassName}
            >
              <option value="">All projects</option>
              {projects.map(([id, title]) => (
                <option key={id} value={id}>
                  {title}
                </option>
              ))}
            </select>
          </div>
          <button
            type="submit"
            className={cn(buttonVariants({ variant: "outline" }), "min-h-11 sm:min-h-9")}
          >
            Apply
          </button>
        </form>
      ) : null}

      {queue.error ? (
        <p role="alert" className="text-destructive text-sm">
          Review comments could not be loaded. Please reload the page.
        </p>
      ) : queue.items.length === 0 ? (
        <WorkspaceEmptyState
          title={filter === "awaiting_admin" ? "No comments waiting" : "No comments in this view"}
          action={{ href: "/admin/projects", label: "Open projects" }}
        >
          {filter === "awaiting_admin"
            ? "Every client review comment has been moderated."
            : "Try another filter."}
          {projectTitle ? ` Showing ${projectTitle} only.` : ""}
        </WorkspaceEmptyState>
      ) : (
        <>
          <p className="text-muted-foreground text-sm" role="status">
            {queue.items.length === 1000 ? "Showing the newest 1,000" : queue.items.length} comment
            {queue.items.length === 1 ? "" : "s"}
            {projectTitle ? ` on ${projectTitle}` : ""}.{" "}
            {projectId ? (
              <Link
                href={
                  filter === "awaiting_admin" ? "/admin/reviews" : `/admin/reviews?status=${filter}`
                }
                className="underline"
              >
                Show all projects
              </Link>
            ) : null}
          </p>
          <ul className="grid gap-3" aria-label="Review comments">
            {queue.items.map((c) => (
              <li key={c.id}>
                <RowCard
                  href={projectSectionHref(c.projectId, "review")}
                  title={c.projectTitle}
                  meta={`Version ${c.version} \u00b7 ${formatTimecode(c.positionMs)} \u00b7 ${
                    c.reviewerLabel ?? "Reviewer"
                  } \u00b7 ${formatDateTime(c.createdAt)}`}
                  chips={
                    <>
                      <StatusChip tone={COMMENT_STATUS_TONE[c.status]}>
                        {COMMENT_STATUS_LABEL[c.status]}
                      </StatusChip>
                      {c.revisionRequestId ? (
                        <StatusChip tone="info">Sent to editor</StatusChip>
                      ) : null}
                    </>
                  }
                  actionLabel={c.status === "awaiting_admin" ? "Moderate" : "Open video review"}
                >
                  <p className="line-clamp-3 break-words whitespace-pre-wrap">{c.body}</p>
                </RowCard>
              </li>
            ))}
          </ul>
        </>
      )}
    </main>
  );
}
