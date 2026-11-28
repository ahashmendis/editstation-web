import type { ReactNode } from "react";

import { EmptyState } from "@/components/empty-state";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { WorkspaceEmptyState } from "@/components/workspace/empty-state";
import { formatDateTime } from "@/features/applications/components/status-badge";
import { getSubmissionData } from "@/features/submissions/queries";

import { buildActivity } from "../model";
import type { EditorProjectDetail } from "../project-data";
import { listConfirmationTimeline, listRevisionTimeline } from "../queries";
import { editorProjectHref } from "../sections";

// Pieces of the editor project sections (moved unchanged from the Phase 1 single page).

export function seconds(value: number | null): string {
  if (value === null) return "";
  const h = Math.floor(value / 3600);
  const m = Math.floor((value % 3600) / 60);
  const s = value % 60;
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/** An outside link (asset, reference): opens in a new tab, inside text. */
export function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="break-all underline">
      {children}
    </a>
  );
}

export function BriefField({ label, value }: { label: string; value: string | null }) {
  if (!value) return null;
  return (
    <div className="grid gap-1">
      <h3 className="text-sm font-medium">{label}</h3>
      <p className="text-sm whitespace-pre-line">{value}</p>
    </div>
  );
}

/** A working section before work has started: what is missing and one button to the overview. */
export function NotStarted({ what, projectId }: { what: string; projectId: string }) {
  return (
    <WorkspaceEmptyState
      title={`${what} open once work has started`}
      action={{ href: editorProjectHref(projectId), label: "Open the overview" }}
    >
      After the studio confirms you and you start the project, this section is where you work.
    </WorkspaceEmptyState>
  );
}

/** Timeline built only from rows this editor can already read (no amounts, no admin notes). */
export async function ProjectActivity({
  projectId,
  negotiations,
  assignments,
}: {
  projectId: string;
  negotiations: EditorProjectDetail["negotiations"];
  assignments: EditorProjectDetail["assignments"];
}) {
  let events: ReturnType<typeof buildActivity> | null = null;
  try {
    const [subs, revisions, confirmations] = await Promise.all([
      getSubmissionData(projectId),
      listRevisionTimeline(projectId),
      listConfirmationTimeline(projectId),
    ]);
    events = buildActivity({
      negotiations,
      assignments,
      confirmations,
      submissions: subs.submissions,
      revisions,
    });
  } catch {
    events = null;
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>Activity</CardTitle>
        <CardDescription>Offers, confirmations, submissions and change requests.</CardDescription>
      </CardHeader>
      <CardContent>
        {events === null ? (
          <p role="alert" className="text-sm">
            Activity could not be loaded. Reload the page to try again.
          </p>
        ) : events.length === 0 ? (
          <EmptyState title="No activity yet" />
        ) : (
          <ol className="grid gap-3">
            {events.map((e) => (
              <li key={e.id} className="grid gap-0.5 border-l-2 pl-3 text-sm">
                <span className="break-words">{e.label}</span>
                <time dateTime={e.at} className="text-muted-foreground text-xs tabular-nums">
                  {formatDateTime(e.at)}
                </time>
              </li>
            ))}
          </ol>
        )}
      </CardContent>
    </Card>
  );
}
