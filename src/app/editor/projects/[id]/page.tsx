import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { EmptyState } from "@/components/empty-state";
import { StatusPill } from "@/components/status-pill";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { SectionLoading } from "@/components/workspace/section-loading";
import { AssignmentPill } from "@/features/access/components/assignment-pill";
import { RespondForms } from "@/features/access/components/forms";
import { NegotiationHistory } from "@/features/access/components/negotiation-history";
import { formatMoney } from "@/features/access/constants";
import { BRIEF_TYPE_LABEL, type BriefType } from "@/features/projects/constants";
import { BriefField, seconds } from "@/features/workspace/components/project-sections";
import { editorProjectId, loadEditorWork } from "@/features/workspace/project-data";
import { legacyTabRedirect } from "@/features/workspace/sections";

export const metadata: Metadata = { title: "Project · Editor · EDITSTATION" };

// Overview section (UX-2): the offer or assignment (reply to an offer here) and the project
// summary with its deliverables. Old `?tab=` links (Phase 1) redirect to their own route.
export default function EditorProjectOverviewPage({
  params,
  searchParams,
}: PageProps<"/editor/projects/[id]">) {
  return (
    <Suspense fallback={<SectionLoading />}>
      <OverviewContent params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function OverviewContent({
  params,
  searchParams,
}: {
  params: PageProps<"/editor/projects/[id]">["params"];
  searchParams: PageProps<"/editor/projects/[id]">["searchParams"];
}) {
  const id = await editorProjectId(params);
  const moved = legacyTabRedirect(id, (await searchParams).tab);
  if (moved) redirect(moved);
  const { detail, working } = await loadEditorWork(id);

  const { project: p, current, negotiations } = detail;
  const confirmed = Boolean(working);
  const briefType = p.brief_type as BriefType;
  const live =
    current &&
    ["offered", "counteroffer_pending", "accepted", "confirmed", "in_progress"].includes(
      current.status,
    );

  return (
    <>
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center gap-3">
            <CardTitle>{confirmed ? "Your assignment" : "Your offer"}</CardTitle>
            {current ? <AssignmentPill status={current.status} viewer="editor" /> : null}
            {p.status === "on_hold" ? (
              <StatusPill tone="warning">Project on hold</StatusPill>
            ) : null}
          </div>
          <CardDescription>
            {confirmed
              ? "The studio has confirmed you for this project."
              : "Pay is agreed before any editing starts. Nothing is final until the studio confirms you."}
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-5">
          {current && live ? (
            <p className="text-sm">
              {current.status === "offered" ? "Offer: " : null}
              {current.status === "counteroffer_pending" ? "Your counteroffer: " : null}
              {current.status === "accepted" ||
              current.status === "confirmed" ||
              current.status === "in_progress"
                ? "Agreed pay: "
                : null}
              <strong className="tabular-nums">
                {current.agreedAmount !== null
                  ? formatMoney(current.agreedAmount, current.agreedCurrency)
                  : formatMoney(current.proposedAmount, current.currency)}
              </strong>
            </p>
          ) : null}

          {!current ? (
            <EmptyState title="No offer yet">
              {p.proposed_amount !== null
                ? `The proposed pay is ${formatMoney(p.proposed_amount, p.proposed_currency)}, but it is not agreed. `
                : ""}
              The studio will send you an offer if they want to work with you on this.
            </EmptyState>
          ) : null}

          {current?.status === "offered" && p.status !== "open" ? (
            <p className="text-muted-foreground text-sm">
              {p.status === "on_hold"
                ? "Replies are paused while the project is on hold."
                : "Replies are paused while the project is not open."}
            </p>
          ) : null}
          {current?.status === "offered" && p.status === "open" ? (
            <RespondForms
              role="editor"
              projectId={p.id}
              assignmentId={current.id}
              currency={current.currency}
              acceptLabel="Accept this offer"
              acceptAmount={formatMoney(current.proposedAmount, current.currency)}
            />
          ) : null}
          {current?.status === "counteroffer_pending" ? (
            <p className="text-muted-foreground text-sm">
              You proposed a different amount. The studio will reply here.
            </p>
          ) : null}
          {current?.status === "accepted" ? (
            <p className="text-muted-foreground text-sm">
              You accepted. The studio will confirm one editor for the project, and you will see the
              full brief here if it is you.
            </p>
          ) : null}
          {current && !live ? (
            <p className="text-muted-foreground text-sm">
              This offer is closed. You will see a new offer here if the studio sends one.
            </p>
          ) : null}

          {negotiations.length > 0 ? (
            <details>
              <summary className="cursor-pointer text-sm font-medium">Offers and replies</summary>
              <div className="pt-3">
                <NegotiationHistory rows={negotiations} viewer="editor" />
              </div>
            </details>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{confirmed ? "Project" : "Summary"}</CardTitle>
          {!confirmed ? (
            <CardDescription>
              This is the short version. You get the full brief if you are confirmed.
            </CardDescription>
          ) : null}
        </CardHeader>
        <CardContent className="grid gap-4">
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-muted-foreground">Brief type</dt>
              <dd>{BRIEF_TYPE_LABEL[briefType]}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Type of service</dt>
              <dd>{detail.serviceLabel ?? "Not set"}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Deadline</dt>
              <dd>{p.deadline ?? "Not set"}</dd>
            </div>
            {confirmed ? (
              <div>
                <dt className="text-muted-foreground">Included revision rounds</dt>
                <dd>{p.revision_allowance}</dd>
              </div>
            ) : null}
          </dl>
          <BriefField label="Summary" value={p.summary} />
          <div className="grid gap-2">
            <h3 className="text-sm font-medium">Deliverables</h3>
            {detail.deliverables.length === 0 ? (
              <p className="text-muted-foreground text-sm">No deliverables listed.</p>
            ) : (
              <ul className="grid gap-2 text-sm">
                {detail.deliverables.map((d) => (
                  <li key={d.id} className="rounded-lg border p-3">
                    <p className="font-medium">{d.name}</p>
                    <p className="text-muted-foreground">
                      {[
                        d.format,
                        d.resolution,
                        d.aspect_ratio,
                        d.duration_seconds === null ? null : `${seconds(d.duration_seconds)} long`,
                      ]
                        .filter(Boolean)
                        .join(" · ") || "No specification given."}
                    </p>
                    {d.notes ? <p className="whitespace-pre-line">{d.notes}</p> : null}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </CardContent>
      </Card>
    </>
  );
}
