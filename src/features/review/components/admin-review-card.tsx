import { StatusPill, type StatusTone } from "@/components/status-pill";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusChip } from "@/components/workspace/status-chip";
import { AdminActionForm } from "@/features/applications/components/admin-action-form";
import { formatDateTime } from "@/features/applications/components/status-badge";

import { closeReviewSessionAction, revokeReviewLinkAction } from "../admin-actions";
import { COMMENT_STATUS_LABEL, COMMENT_STATUS_TONE } from "../moderation";
import type { AdminReviewData } from "../queries";
import type { AdminReviewLink } from "../schemas";
import { formatFrames, formatTimecode } from "../timecode";
import { PROVIDER_LABEL, type VideoProvider } from "../video-source";
import { CreateReviewLinkForm, CreateReviewSessionForm } from "./admin-forms";
import { ModerationSheet } from "./moderation-sheet";

const LINK_STATE: Record<AdminReviewLink["state"], { label: string; tone: StatusTone }> = {
  active: { label: "Active", tone: "success" },
  expired: { label: "Expired", tone: "neutral" },
  revoked: { label: "Revoked", tone: "danger" },
};

/**
 * Admin project page: client video reviews per version (Phase 2a). Start a review of a submitted
 * version, share links (URL shown once), revoke links, close the review, and read the original
 * timecoded comments. Phase 3a: each comment is moderated here (approve with an editor-facing
 * instruction, reject, reopen, resolve, internal note); approved comments reach the editor only
 * when the admin sends them with a change request on the Submissions page.
 */
export function AdminVideoReviewCard({
  projectId,
  versions,
  data,
  archived,
}: {
  projectId: string;
  versions: { id: string; version: number }[];
  data: AdminReviewData;
  archived: boolean;
}) {
  const openBySubmission = new Set(
    data.sessions.filter((s) => s.status === "open").map((s) => s.submissionId),
  );
  const canStart = !archived && versions.some((v) => !openBySubmission.has(v.id));

  return (
    <Card>
      <CardHeader>
        <CardTitle>Video review</CardTitle>
        <CardDescription>
          A reviewer opens a private link with no account, watches a version and leaves timecoded
          comments. Comments stay with the version they were made on. Moderate each one; approved
          comments reach the editor only when you tick them while requesting changes on Submissions.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-6">
        {data.error ? (
          <p role="alert" className="text-destructive text-sm">
            Reviews could not be loaded. Please reload the page.
          </p>
        ) : null}

        {versions.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            No version has been submitted yet. A review can start once the editor submits work.
          </p>
        ) : canStart ? (
          <details className="rounded-lg border p-3">
            <summary className="cursor-pointer text-sm font-medium">Start a review</summary>
            <div className="pt-4">
              <CreateReviewSessionForm
                projectId={projectId}
                versions={versions.map((v) => ({
                  ...v,
                  hasOpenReview: openBySubmission.has(v.id),
                }))}
              />
            </div>
          </details>
        ) : (
          <p className="text-muted-foreground text-sm">
            {archived
              ? "This project is archived; no new reviews can start."
              : "Every version already has an open review. Close one to start another."}
          </p>
        )}

        {data.sessions.length === 0 && !data.error ? (
          <p className="text-muted-foreground text-sm">No reviews yet.</p>
        ) : (
          <ol className="grid gap-4">
            {data.sessions.map((s) => {
              const comments = data.comments.filter((c) => c.sessionId === s.id);
              const open = s.status === "open";
              return (
                <li
                  key={s.id}
                  className="grid gap-4 rounded-lg border p-3"
                  aria-label={`Review of version ${s.version}`}
                >
                  <div className="grid gap-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-medium">
                        Version {s.version}
                        {s.versionLabel ? ` · ${s.versionLabel}` : ""}
                      </h3>
                      <StatusPill tone={open ? "info" : "neutral"}>
                        {open ? "Open" : "Closed"}
                      </StatusPill>
                    </div>
                    <p className="text-muted-foreground text-xs break-all">
                      {PROVIDER_LABEL[s.videoProvider as VideoProvider] ?? s.videoProvider}:{" "}
                      {s.videoRef}
                    </p>
                    <p className="text-muted-foreground text-xs">
                      Started {formatDateTime(s.createdAt)}
                      {s.reviewDeadline ? ` · deadline ${formatDateTime(s.reviewDeadline)}` : ""}
                      {s.closedAt ? ` · closed ${formatDateTime(s.closedAt)}` : ""}
                    </p>
                  </div>

                  <section className="grid gap-2" aria-label="Review links">
                    <h4 className="text-sm font-medium">Links</h4>
                    {s.links.length === 0 ? (
                      <p className="text-muted-foreground text-sm">No links yet.</p>
                    ) : (
                      <ul className="divide-y rounded-md border">
                        {s.links.map((l) => (
                          <li key={l.id} className="grid gap-2 p-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-xs">
                                Created {formatDateTime(l.created_at)} · expires{" "}
                                {formatDateTime(l.expires_at)}
                              </span>
                              <StatusPill tone={LINK_STATE[l.state].tone}>
                                {LINK_STATE[l.state].label}
                              </StatusPill>
                            </div>
                            <p className="text-muted-foreground text-xs">
                              {l.view_count} view{l.view_count === 1 ? "" : "s"} · {l.comment_count}{" "}
                              comment{l.comment_count === 1 ? "" : "s"}
                              {l.last_used_at
                                ? ` · last used ${formatDateTime(l.last_used_at)}`
                                : ""}
                            </p>
                            {l.state === "active" ? (
                              <AdminActionForm
                                action={revokeReviewLinkAction}
                                submitLabel="Revoke link"
                                variant="outline"
                                confirm="Revoke this link? It stops working at once."
                              >
                                <input type="hidden" name="projectId" value={projectId} />
                                <input type="hidden" name="linkId" value={l.id} />
                              </AdminActionForm>
                            ) : null}
                          </li>
                        ))}
                      </ul>
                    )}
                    {open && !archived ? (
                      <CreateReviewLinkForm projectId={projectId} sessionId={s.id} />
                    ) : null}
                  </section>

                  <section className="grid gap-2" aria-label={`Comments on version ${s.version}`}>
                    <h4 className="text-sm font-medium">Comments ({comments.length})</h4>
                    {comments.length === 0 ? (
                      <p className="text-muted-foreground text-sm">No comments yet.</p>
                    ) : (
                      <ol className="divide-y rounded-md border">
                        {comments.map((c) => {
                          const frames = formatFrames(c.positionMs, c.fps);
                          return (
                            <li key={c.id} className="grid gap-1 p-3">
                              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                                <span className="font-medium tabular-nums">
                                  {formatTimecode(c.positionMs)}
                                </span>
                                {frames ? (
                                  <span className="text-muted-foreground tabular-nums">
                                    {frames}
                                  </span>
                                ) : null}
                                <span className="text-muted-foreground">Version {c.version}</span>
                                <span className="text-muted-foreground min-w-0 break-words">
                                  {c.reviewerLabel ?? "Reviewer"} · {formatDateTime(c.createdAt)}
                                </span>
                                <StatusChip tone={COMMENT_STATUS_TONE[c.status]}>
                                  {COMMENT_STATUS_LABEL[c.status]}
                                </StatusChip>
                                {c.revisionRequestId ? (
                                  <StatusChip tone="info">Sent to editor</StatusChip>
                                ) : null}
                              </div>
                              <p className="text-sm break-words whitespace-pre-wrap">{c.body}</p>
                              {c.editorInstruction &&
                              (c.status === "approved_for_editor" ||
                                c.status === "resolved" ||
                                c.editorInstruction !== c.body) ? (
                                <p className="text-sm break-words whitespace-pre-wrap">
                                  <span className="font-medium">Instruction for the editor: </span>
                                  {c.editorInstruction}
                                </p>
                              ) : null}
                              {c.internalNote ? (
                                <p className="text-muted-foreground text-sm break-words whitespace-pre-wrap">
                                  <span className="font-medium">Internal note: </span>
                                  {c.internalNote}
                                </p>
                              ) : null}
                              {!archived ? (
                                <div className="pt-1">
                                  <ModerationSheet
                                    projectId={projectId}
                                    comment={{
                                      id: c.id,
                                      version: c.version,
                                      positionMs: c.positionMs,
                                      body: c.body,
                                      status: c.status,
                                      editorInstruction: c.editorInstruction,
                                      internalNote: c.internalNote,
                                      attached: c.revisionRequestId !== null,
                                    }}
                                  />
                                </div>
                              ) : null}
                            </li>
                          );
                        })}
                      </ol>
                    )}
                  </section>

                  {open ? (
                    <AdminActionForm
                      action={closeReviewSessionAction}
                      submitLabel="Close review"
                      variant="outline"
                      confirm="Close this review? Its links will take no more comments."
                    >
                      <input type="hidden" name="projectId" value={projectId} />
                      <input type="hidden" name="sessionId" value={s.id} />
                    </AdminActionForm>
                  ) : null}
                </li>
              );
            })}
          </ol>
        )}
      </CardContent>
    </Card>
  );
}
