import type { Metadata } from "next";
import { Suspense } from "react";

import { EmptyState } from "@/components/empty-state";
import { StatusPill } from "@/components/status-pill";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { SectionLoading } from "@/components/workspace/section-loading";
import { ConfirmAssetAccessForm, ReportAssetForm } from "@/features/access/components/forms";
import {
  ASSET_ACCESS_STATUS_LABEL,
  ASSET_ACCESS_STATUS_TONE,
  ASSET_PROVIDER_LABEL,
  type AssetAccessStatus,
  type AssetProvider,
} from "@/features/access/constants";
import { ExternalLink, seconds } from "@/features/workspace/components/project-sections";
import { editorProjectId, loadEditorWork } from "@/features/workspace/project-data";

export const metadata: Metadata = { title: "Files · Project · Editor · EDITSTATION" };

// Files section (UX-2): the assets supplied for the project (confirm you can open one, or report
// it) and the references. Both lists are what RLS shows this editor (everything once confirmed).
export default function EditorProjectFilesPage({
  params,
}: PageProps<"/editor/projects/[id]/files">) {
  return (
    <Suspense fallback={<SectionLoading />}>
      <FilesContent params={params} />
    </Suspense>
  );
}

async function FilesContent({ params }: { params: Promise<{ id: string }> }) {
  const id = await editorProjectId(params);
  const { detail, working } = await loadEditorWork(id);
  const p = detail.project;
  const confirmed = Boolean(working);

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Assets</CardTitle>
          <CardDescription>
            Material supplied for the project. Links are shared by the client with your account.
            {confirmed
              ? " If one does not open, report it so the studio can sort out access."
              : " You will see all assets if you are confirmed."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {detail.assets.length === 0 ? (
            <EmptyState title="No assets to show" />
          ) : (
            <ul className="grid gap-3">
              {detail.assets.map((a) => {
                const status = a.access_status as AssetAccessStatus;
                const reported = detail.openReportAssetIds.includes(a.id);
                // Stale when older than this editor's own confirmation (an earlier assignment).
                const saidOpen =
                  a.editor_confirmed_at !== null &&
                  working?.confirmedAt != null &&
                  a.editor_confirmed_at >= working.confirmedAt;
                return (
                  <li key={a.id} className="grid gap-2 rounded-lg border p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium">{a.label}</span>
                      <span className="text-muted-foreground">
                        {[a.kind, ASSET_PROVIDER_LABEL[a.provider as AssetProvider]]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </div>
                    <span className="flex flex-wrap items-center gap-2">
                      <StatusPill tone={ASSET_ACCESS_STATUS_TONE[status]}>
                        {ASSET_ACCESS_STATUS_LABEL[status]}
                      </StatusPill>
                    </span>
                    <ExternalLink href={a.url}>{a.url}</ExternalLink>
                    {a.description ? <p className="whitespace-pre-line">{a.description}</p> : null}
                    {a.access_instructions ? (
                      <p className="whitespace-pre-line">
                        <span className="font-medium">How to get access: </span>
                        {a.access_instructions}
                      </p>
                    ) : null}
                    {a.notes ? <p className="whitespace-pre-line">{a.notes}</p> : null}
                    {confirmed ? (
                      reported ? (
                        <p className="text-muted-foreground">
                          You reported this as inaccessible. The studio is sorting out access.
                        </p>
                      ) : (
                        <div className="grid gap-3">
                          {saidOpen ? (
                            <p className="text-muted-foreground">
                              You told the studio you can open this.
                            </p>
                          ) : status !== "verified" ? (
                            <ConfirmAssetAccessForm
                              projectId={p.id}
                              assetId={a.id}
                              label={a.label}
                            />
                          ) : null}
                          <ReportAssetForm projectId={p.id} assetId={a.id} label={a.label} />
                        </div>
                      )
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>References</CardTitle>
          <CardDescription>
            References show the style or pacing the client likes. A link is not permission to copy
            someone else&apos;s footage, music or other material. Use only what the studio supplies
            or what you have the right to use.
            {!confirmed ? " You will see every reference if you are confirmed." : ""}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {detail.references.length === 0 ? (
            <EmptyState title="No references to show" />
          ) : (
            <ul className="grid gap-3">
              {detail.references.map((r) => (
                <li key={r.id} className="grid gap-1 rounded-lg border p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">{r.title ?? "Reference"}</span>
                    <StatusPill tone={r.priority === "essential" ? "info" : "neutral"}>
                      {r.priority === "essential" ? "Essential" : "Optional"}
                    </StatusPill>
                  </div>
                  <ExternalLink href={r.url}>{r.url}</ExternalLink>
                  {r.start_seconds !== null ? (
                    <p className="text-muted-foreground">
                      From {seconds(r.start_seconds)}
                      {r.end_seconds !== null ? ` to ${seconds(r.end_seconds)}` : ""}
                    </p>
                  ) : null}
                  {r.category ? <p className="text-muted-foreground">{r.category}</p> : null}
                  {r.observation_notes ? (
                    <p className="whitespace-pre-line">{r.observation_notes}</p>
                  ) : null}
                  {confirmed && r.access_notes ? (
                    <p className="text-muted-foreground whitespace-pre-line">
                      Access: {r.access_notes}
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </>
  );
}
