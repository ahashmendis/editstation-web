import type { Metadata } from "next";
import { Suspense } from "react";

import { EmptyState } from "@/components/empty-state";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { SectionLoading } from "@/components/workspace/section-loading";
import { AdminBriefAccessPanels } from "@/features/access/components/admin-panels";
import { getProjectAccessData } from "@/features/access/queries";
import { formatDateTime } from "@/features/applications/components/status-badge";
import { BriefEditorForm } from "@/features/projects/components/project-forms";
import type { BriefType } from "@/features/projects/constants";
import { projectFlags } from "@/features/projects/workspace";
import { requireProjectDetail, workspaceProjectId } from "@/features/projects/workspace-data";

export const metadata: Metadata = { title: "Brief · Project · Admin · EDITSTATION" };

// Brief section (UX-1): the brief, deliverables and references, asset links, what invited editors
// see before confirmation, and the version history. Panels moved here unchanged.
export default function ProjectBriefPage({ params }: PageProps<"/admin/projects/[id]/brief">) {
  return (
    <Suspense fallback={<SectionLoading />}>
      <BriefContent params={params} />
    </Suspense>
  );
}

const str = (value: string | number | null | undefined) =>
  value === null || value === undefined ? "" : String(value);

async function BriefContent({ params }: { params: Promise<{ id: string }> }) {
  const id = await workspaceProjectId(params);
  const [detail, access] = await Promise.all([requireProjectDetail(id), getProjectAccessData(id)]);
  const { project: p, versions, currentBrief, deliverables, references } = detail;
  const { locked, opened } = projectFlags(p);
  const briefType = p.brief_type as BriefType;

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Brief</CardTitle>
          <CardDescription>
            Instructions, deliverables and references that editors will confirm.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <BriefEditorForm
            key={[
              p.current_brief_version,
              ...deliverables.map((d) => d.id),
              ...references.map((r) => r.id),
            ].join(":")}
            projectId={p.id}
            briefType={briefType}
            currentVersion={p.current_brief_version}
            opened={opened}
            locked={locked}
            brief={{
              instructions: str(currentBrief?.instructions),
              desiredOutcome: str(currentBrief?.desired_outcome),
              audience: str(currentBrief?.audience),
              coreMessage: str(currentBrief?.core_message),
              brandConstraints: str(currentBrief?.brand_constraints),
              mandatoryContent: str(currentBrief?.mandatory_content),
              prohibitedContent: str(currentBrief?.prohibited_content),
            }}
            deliverables={deliverables.map((d) => ({
              id: d.id,
              name: d.name,
              format: str(d.format),
              resolution: str(d.resolution),
              aspectRatio: str(d.aspect_ratio),
              durationSeconds: str(d.duration_seconds),
              notes: str(d.notes),
            }))}
            references={references.map((r) => ({
              id: r.id,
              title: r.title ?? "",
              url: r.url,
              startSeconds: str(r.start_seconds),
              endSeconds: str(r.end_seconds),
              observationNotes: str(r.observation_notes),
              priority: r.priority,
              category: str(r.category),
              accessNotes: str(r.access_notes),
            }))}
          />
        </CardContent>
      </Card>

      <AdminBriefAccessPanels
        projectId={p.id}
        locked={locked}
        references={references.map((r) => ({
          id: r.id,
          title: r.title,
          early_access: r.early_access,
        }))}
        data={access}
      />

      <Card>
        <CardHeader>
          <CardTitle>Version history</CardTitle>
          <CardDescription>Earlier versions are kept exactly as they were.</CardDescription>
        </CardHeader>
        <CardContent>
          {versions.length === 0 ? (
            <EmptyState title="No versions yet" />
          ) : (
            <ol className="grid gap-3 text-sm">
              {versions.map((v) => (
                <li key={v.id} className="border-t pt-3 first:border-t-0 first:pt-0">
                  <div className="flex flex-wrap justify-between gap-2">
                    <span className="font-medium">
                      Version {v.version}
                      {v.version === p.current_brief_version ? " (current)" : ""}
                    </span>
                    <span className="text-muted-foreground tabular-nums">
                      {formatDateTime(v.created_at)}
                    </span>
                  </div>
                  <p className="text-muted-foreground">
                    {v.change_summary ?? "First version."}
                    {v.version > 1
                      ? v.requires_reacknowledgement
                        ? " Editors must confirm again."
                        : " No new confirmation needed."
                      : ""}
                  </p>
                </li>
              ))}
            </ol>
          )}
        </CardContent>
      </Card>
    </>
  );
}
