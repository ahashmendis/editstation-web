import { StatusPill } from "@/components/status-pill";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusChip } from "@/components/workspace/status-chip";
import {
  REVISION_STATUS_LABEL,
  REVISION_STATUS_TONE,
  REVISION_TYPE_LABEL,
  type RevisionStatus,
  type RevisionType,
} from "@/features/submissions/constants";
import { cn } from "@/lib/utils";

import { editorItemStatus, groupFeedbackByRound, type FeedbackItem } from "../moderation";
import { formatTimecode } from "../timecode";

/**
 * Editor project Feedback section (Phase 3a): the timecoded review items the studio approved and
 * sent with a change request, grouped by round. Each item is the version, the timecode (same format
 * as the review player), the studio's instruction and its status; never the reviewer's own words or
 * name. "Open your version" opens the editor's own submission link for that round. No player in 3a.
 */
export function EditorFeedbackItems({
  items,
  submissionLinks,
}: {
  /** null when the read failed. */
  items: FeedbackItem[] | null;
  /** The editor's own submission link per version number (from their submissions). */
  submissionLinks: Record<number, string>;
}) {
  if (items !== null && items.length === 0) return null;
  const rounds = items ? groupFeedbackByRound(items) : [];

  return (
    <Card>
      <CardHeader>
        <CardTitle>Timecoded notes</CardTitle>
        <CardDescription>
          Points the studio sent with a change request, at the moment in your version they refer to.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-6">
        {items === null ? (
          <p role="alert" className="text-destructive text-sm">
            The timecoded notes could not be loaded. Please reload the page.
          </p>
        ) : (
          rounds.map((round) => {
            const link = submissionLinks[round.version];
            const type = REVISION_TYPE_LABEL[round.roundType as RevisionType] ?? "Change request";
            const status = round.roundStatus as RevisionStatus;
            return (
              <section
                key={round.revisionRequestId}
                className="grid gap-3"
                aria-label={`${type} on version ${round.version}`}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-medium">
                    {type} {"\u00b7"} version {round.version}
                  </h3>
                  {REVISION_STATUS_LABEL[status] ? (
                    <StatusPill tone={REVISION_STATUS_TONE[status]}>
                      {REVISION_STATUS_LABEL[status]}
                    </StatusPill>
                  ) : null}
                  <span className="text-muted-foreground text-xs">
                    {round.items.length} note{round.items.length === 1 ? "" : "s"}
                  </span>
                </div>
                {link ? (
                  <a
                    href={link}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={cn(
                      buttonVariants({ variant: "outline" }),
                      "min-h-11 w-full sm:min-h-9 sm:w-fit",
                    )}
                  >
                    Open your version {round.version}
                    <span className="sr-only"> (opens in a new tab)</span>
                  </a>
                ) : null}
                <ol className="divide-y rounded-md border" aria-label="Notes in time order">
                  {round.items.map((item) => {
                    const s = editorItemStatus(item.status);
                    return (
                      <li key={item.id} className="grid gap-1 p-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-medium tabular-nums">
                            {formatTimecode(item.positionMs)}
                          </span>
                          <span className="text-muted-foreground text-xs">
                            Version {item.version}
                          </span>
                          <StatusChip tone={s.tone}>{s.label}</StatusChip>
                        </div>
                        <p className="text-sm break-words whitespace-pre-wrap">
                          {item.instruction}
                        </p>
                      </li>
                    );
                  })}
                </ol>
              </section>
            );
          })
        )}
      </CardContent>
    </Card>
  );
}
