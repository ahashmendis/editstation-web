import type { Metadata } from "next";
import { Suspense } from "react";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { WorkspaceEmptyState } from "@/components/workspace/empty-state";
import { SectionLoading } from "@/components/workspace/section-loading";
import { formatDateTime } from "@/features/applications/components/status-badge";
import { clientProjectId, requireClientProject } from "@/features/client-area/project-data";

export const metadata: Metadata = { title: "Updates · Project · Client · EDITSTATION" };

// Updates section (UX-3): the studio's published progress notes, newest first. Withdrawn or
// unpublished notes never reach the client (client_get_project returns published ones only).
export default function ClientProjectUpdatesPage({
  params,
}: PageProps<"/client/projects/[id]/updates">) {
  return (
    <Suspense fallback={<SectionLoading />}>
      <Updates params={params} />
    </Suspense>
  );
}

async function Updates({
  params,
}: {
  params: PageProps<"/client/projects/[id]/updates">["params"];
}) {
  const id = await clientProjectId(params);
  const project = await requireClientProject(id);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Updates from the studio</CardTitle>
        <CardDescription>Newest first.</CardDescription>
      </CardHeader>
      <CardContent>
        {project.updates.length === 0 ? (
          <WorkspaceEmptyState title="No updates yet">
            The studio posts progress notes here as the project moves along.
          </WorkspaceEmptyState>
        ) : (
          <ol className="grid gap-4" aria-label="Updates, newest first">
            {project.updates.map((u) => (
              <li key={u.id} className="border-l-2 pl-3">
                <p className="text-muted-foreground text-xs tabular-nums">
                  {formatDateTime(u.published_at)}
                </p>
                <p className="text-sm break-words whitespace-pre-wrap">{u.body}</p>
              </li>
            ))}
          </ol>
        )}
      </CardContent>
    </Card>
  );
}
