import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { EmptyState } from "@/components/empty-state";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { SectionLoading } from "@/components/workspace/section-loading";
import { AdminNotesPanel } from "@/features/access/components/admin-panels";
import { getProjectAccessData } from "@/features/access/queries";
import { formatDateTime } from "@/features/applications/components/status-badge";
import { activityLabel } from "@/features/projects/constants";
import {
  PROJECT_SECTION_LABEL,
  projectSectionForAction,
  projectSectionHref,
} from "@/features/projects/sections";
import { requireProjectDetail, workspaceProjectId } from "@/features/projects/workspace-data";

export const metadata: Metadata = { title: "Activity · Project · Admin · EDITSTATION" };

// Activity section (UX-1): the admin notes log and the project history. Each history entry opens
// the section it belongs to.
export default function ProjectActivityPage({
  params,
}: PageProps<"/admin/projects/[id]/activity">) {
  return (
    <Suspense fallback={<SectionLoading />}>
      <ActivityContent params={params} />
    </Suspense>
  );
}

async function ActivityContent({ params }: { params: Promise<{ id: string }> }) {
  const id = await workspaceProjectId(params);
  const [detail, access] = await Promise.all([requireProjectDetail(id), getProjectAccessData(id)]);
  const { activity } = detail;

  return (
    <>
      <AdminNotesPanel projectId={id} data={access} />

      <Card>
        <CardHeader>
          <CardTitle>History</CardTitle>
          <CardDescription>The latest 30 changes to this project.</CardDescription>
        </CardHeader>
        <CardContent>
          {activity.length === 0 ? (
            <EmptyState title="Nothing recorded yet" />
          ) : (
            <ul className="grid gap-2 text-sm">
              {activity.map((entry) => {
                const section = projectSectionForAction(entry.action);
                return (
                  <li
                    key={entry.id}
                    className="flex flex-wrap items-baseline justify-between gap-2"
                  >
                    {section === "activity" ? (
                      <span>{activityLabel(entry.action)}</span>
                    ) : (
                      <Link
                        href={projectSectionHref(id, section)}
                        className="underline underline-offset-4"
                      >
                        {activityLabel(entry.action)}
                        <span className="sr-only"> (open {PROJECT_SECTION_LABEL[section]})</span>
                      </Link>
                    )}
                    <span className="text-muted-foreground tabular-nums">
                      {formatDateTime(entry.created_at)}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>
    </>
  );
}
