import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { Loading } from "@/components/auth-shell";
import { buttonVariants } from "@/components/ui/button";
import { WorkspaceEmptyState } from "@/components/workspace/empty-state";
import { PageHeader } from "@/components/workspace/page-header";
import { RowCard } from "@/components/workspace/row-card";
import { formatDateTime } from "@/features/applications/components/status-badge";
import { formatDay, requestStatus } from "@/features/client-area/constants";
import { RequestStatusChip } from "@/features/client-area/components/client-ui";
import { isRequestAwaitingStudio } from "@/features/client-area/dashboard";
import { listClientRequests } from "@/features/client-area/queries";
import type { ClientRequestRow } from "@/features/client-area/schemas";
import { CLIENT_NEW_PROJECT_HREF, clientProjectHref } from "@/features/client-area/sections";
import { requireClient } from "@/lib/auth/access";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "My requests · Client · EDITSTATION" };

export default function ClientRequestsPage() {
  return (
    <Suspense fallback={<Loading />}>
      <RequestsList />
    </Suspense>
  );
}

function RequestBody({ r }: { r: ClientRequestRow }) {
  const wish = formatDay(r.expected_deadline);
  return (
    <>
      <p className="text-muted-foreground line-clamp-3 break-words whitespace-pre-wrap">
        {r.description}
      </p>
      <p className="text-muted-foreground text-xs">
        Sent {formatDateTime(r.submitted_at)}
        {wish ? ` · you asked for ${wish}` : ""}
      </p>
      <p className="text-muted-foreground text-xs">{requestStatus(r.request_status).hint}</p>
    </>
  );
}

async function RequestsList() {
  await requireClient();
  const requests = await listClientRequests();
  const awaiting = requests.filter((r) => isRequestAwaitingStudio(r.request_status)).length;
  const newProject = (
    <Link
      href={CLIENT_NEW_PROJECT_HREF}
      className={cn(buttonVariants(), "min-h-11 w-full sm:min-h-9 sm:w-auto")}
    >
      New project
    </Link>
  );

  return (
    <main className="mx-auto grid w-full max-w-4xl min-w-0 gap-8 px-4 py-10">
      <PageHeader
        title="My requests"
        subtitle={
          requests.length > 0
            ? `Projects you asked the studio for, and where each request stands. ${awaiting} awaiting the studio.`
            : "Projects you asked the studio for, and where each request stands."
        }
        breadcrumbs={[{ label: "Overview", href: "/client" }, { label: "My requests" }]}
        primaryAction={newProject}
      />

      {requests.length === 0 ? (
        <WorkspaceEmptyState
          title="No requests yet"
          action={{ href: CLIENT_NEW_PROJECT_HREF, label: "New project" }}
        >
          When you send the studio a new project, it appears here until it becomes a project.
        </WorkspaceEmptyState>
      ) : (
        <ul className="grid gap-3">
          {requests.map((r) => (
            <li key={r.id} data-testid="client-request">
              {r.project_id ? (
                // Whole-row target: the request became a project the client can open.
                <RowCard
                  href={clientProjectHref(r.project_id)}
                  title={r.service_type_label}
                  chips={<RequestStatusChip status={r.request_status} />}
                  actionLabel="Open the project"
                >
                  <RequestBody r={r} />
                </RowCard>
              ) : (
                // Nothing to open yet: a plain card, no button.
                <div className="bg-card text-card-foreground grid min-w-0 gap-3 rounded-xl border p-4">
                  <p className="font-medium break-words">{r.service_type_label}</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <RequestStatusChip status={r.request_status} />
                  </div>
                  <div className="grid min-w-0 gap-2 text-sm">
                    <RequestBody r={r} />
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
