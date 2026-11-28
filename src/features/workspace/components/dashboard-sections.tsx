import { ChevronRight } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { EmptyState } from "@/components/empty-state";
import { StatusPill } from "@/components/status-pill";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDateTime } from "@/features/applications/components/status-badge";
import { notificationHref, type NotificationRow } from "@/features/notifications/constants";
import { Money } from "@/features/payments/components/money";
import { PaymentStatusPill } from "@/features/payments/components/payment-status-pill";
import { lineLabel } from "@/features/payments/constants";
import {
  OUTCOME_LABEL,
  OUTCOME_TONE,
  REVISION_STATUS_LABEL,
  REVISION_STATUS_TONE,
  REVISION_TYPE_LABEL,
} from "@/features/submissions/constants";
import { cn } from "@/lib/utils";

import { feedbackGroupOf, isActiveStage, outstandingPayments, upcomingDeadlines } from "../model";
import type { EditorWorkspace } from "../queries";
import { editorProjectHref } from "../sections";
import type { RowWithStep } from "../step-data";
import { StageChip } from "./editor-step";

const LIMIT = 5;

/** A section's "see all" action: a real button, not a text link. */
function SectionButton({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className={cn(buttonVariants({ variant: "outline" }), "min-h-11 w-full sm:min-h-9 sm:w-fit")}
    >
      {children}
    </Link>
  );
}

type DashRow = {
  id: string;
  href: string | null;
  title: string;
  meta?: ReactNode;
  trailing?: ReactNode;
};

/**
 * Short dashboard lists: each row is one whole-row target (44px, hover and focus on the full row)
 * to the right project section; rows without a page are plain text.
 */
function DashRows({ rows, label }: { rows: DashRow[]; label: string }) {
  return (
    <ul aria-label={label} className="-mx-2 grid gap-1 text-sm">
      {rows.map((r) => {
        const body = (
          <>
            <span className="grid min-w-0 flex-1 gap-0.5">
              <span className="font-medium break-words">{r.title}</span>
              {r.meta ? (
                <span className="text-muted-foreground text-xs break-words">{r.meta}</span>
              ) : null}
            </span>
            {r.trailing ? (
              <span className="flex shrink-0 flex-wrap items-center justify-end gap-2">
                {r.trailing}
              </span>
            ) : null}
            {r.href ? (
              <ChevronRight aria-hidden className="text-muted-foreground size-4 shrink-0" />
            ) : null}
          </>
        );
        const row = "flex min-h-11 min-w-0 items-center gap-3 rounded-lg px-2 py-2";
        return (
          <li key={r.id}>
            {r.href ? (
              <Link
                href={r.href}
                className={cn(
                  row,
                  "hover:bg-muted focus-visible:ring-ring hover:border-border border border-transparent transition-colors focus-visible:ring-2 focus-visible:outline-none",
                )}
              >
                {body}
              </Link>
            ) : (
              <div className={row}>{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Buttons to the existing editor pages. */
export function QuickActions() {
  const links = [
    { href: "/editor/projects", label: "My projects" },
    { href: "/editor/feedback", label: "Feedback & revisions" },
    { href: "/editor/opportunities", label: "Open opportunities" },
    { href: "/editor/earnings", label: "Earnings" },
  ];
  return (
    <nav aria-label="Quick actions" className="flex flex-wrap gap-2">
      {links.map((l) => (
        <Link
          key={l.href}
          href={l.href}
          className={cn(buttonVariants({ variant: "outline" }), "min-h-11 sm:min-h-9")}
        >
          {l.label}
        </Link>
      ))}
    </nav>
  );
}

export function RecentNotifications({ rows }: { rows: NotificationRow[] | null }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Recent notifications</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3">
        {rows === null ? (
          <p role="alert" className="text-sm">
            Notifications could not be loaded. Reload the page to try again.
          </p>
        ) : rows.length === 0 ? (
          <EmptyState title="No notifications yet" />
        ) : (
          <DashRows
            label="Recent notifications"
            rows={rows.map((n) => ({
              id: n.id,
              href: notificationHref(n),
              title: n.title,
              meta: formatDateTime(n.created_at),
              trailing: n.read_at === null ? <StatusPill tone="info">Unread</StatusPill> : null,
            }))}
          />
        )}
        <SectionButton href="/notifications">All notifications</SectionButton>
      </CardContent>
    </Card>
  );
}

/** Dashboard sections built from the editor's own workspace data. `today` is YYYY-MM-DD. */
export function WorkSummary({
  workspace,
  rows,
  today,
}: {
  workspace: EditorWorkspace;
  /** The workspace rows with their next steps. */
  rows: RowWithStep[];
  today: string;
}) {
  const active = rows.filter((r) => isActiveStage(r.stage));
  const deadlines = upcomingDeadlines(rows, today).slice(0, LIMIT);
  const openRevisions = workspace.revisions.filter((r) => {
    const group = feedbackGroupOf(r.status);
    return group === "open" || group === "in_progress";
  });
  const outstanding = outstandingPayments(workspace.payments).slice(0, LIMIT);
  const title = (id: string) => workspace.titles.get(id) ?? "Project";

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Active projects</CardTitle>
          <CardDescription>Projects where the studio has confirmed you.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3">
          {active.length === 0 ? (
            <EmptyState title="No active projects">
              Once you accept an offer and the studio confirms you, the project appears here with
              its full brief.
            </EmptyState>
          ) : (
            <DashRows
              label="Active projects"
              rows={active.slice(0, LIMIT).map((r) => ({
                id: r.id,
                href: editorProjectHref(r.id, r.nextStep.section),
                title: r.title,
                meta: `${r.nextStep.by === "you" ? "You" : "Studio"}: ${r.nextStep.label}`,
                trailing: <StageChip stage={r.stage} />,
              }))}
            />
          )}
          <SectionButton href="/editor/projects?filter=active">All active projects</SectionButton>
        </CardContent>
      </Card>

      <div className="grid min-w-0 gap-6 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Upcoming deadlines</CardTitle>
            <CardDescription>Deadlines you confirmed with the brief.</CardDescription>
          </CardHeader>
          <CardContent>
            {deadlines.length === 0 ? (
              <EmptyState title="No confirmed deadlines" />
            ) : (
              <DashRows
                label="Upcoming deadlines"
                rows={deadlines.map(({ row, overdue }) => ({
                  id: row.id,
                  href: editorProjectHref(row.id),
                  title: row.title,
                  meta: <span className="tabular-nums">Due {row.deadline}</span>,
                  trailing: overdue ? <StatusPill tone="danger">Overdue</StatusPill> : null,
                }))}
              />
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Open change requests</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3">
            {openRevisions.length === 0 ? (
              <EmptyState title="No open change requests" />
            ) : (
              <DashRows
                label="Open change requests"
                rows={openRevisions.slice(0, LIMIT).map((r) => ({
                  id: r.id,
                  href: editorProjectHref(r.projectId, "feedback"),
                  title: title(r.projectId),
                  meta: `${REVISION_TYPE_LABEL[r.type]}${r.roundNumber ? ` · round ${r.roundNumber}` : ""}`,
                  trailing: (
                    <StatusPill tone={REVISION_STATUS_TONE[r.status]}>
                      {REVISION_STATUS_LABEL[r.status]}
                    </StatusPill>
                  ),
                }))}
              />
            )}
            <SectionButton href="/editor/feedback">All feedback and revisions</SectionButton>
          </CardContent>
        </Card>

        <Card className="md:col-span-2">
          <CardHeader>
            <CardTitle>Recent submissions</CardTitle>
          </CardHeader>
          <CardContent>
            {workspace.submissions.length === 0 ? (
              <EmptyState title="No submissions yet" />
            ) : (
              <DashRows
                label="Recent submissions"
                rows={workspace.submissions.slice(0, LIMIT).map((s) => ({
                  id: s.id,
                  href: editorProjectHref(s.projectId, "submissions"),
                  title: title(s.projectId),
                  meta: (
                    <>
                      Version {s.version} ·{" "}
                      <span className="tabular-nums">{formatDateTime(s.submittedAt)}</span>
                    </>
                  ),
                  trailing: s.outcome ? (
                    <StatusPill tone={OUTCOME_TONE[s.outcome]}>
                      {OUTCOME_LABEL[s.outcome]}
                    </StatusPill>
                  ) : (
                    <StatusPill tone="info">Waiting for review</StatusPill>
                  ),
                }))}
              />
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Outstanding pay</CardTitle>
          <CardDescription>Your own pay milestones that are not paid yet.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3">
          {outstanding.length === 0 ? (
            <EmptyState title="Nothing outstanding" />
          ) : (
            <DashRows
              label="Outstanding pay"
              rows={outstanding.map((p) => ({
                id: p.id,
                href: editorProjectHref(p.projectId, "pay"),
                title: p.projectTitle,
                meta: `${lineLabel(p.lineKind, p.milestoneSeq)}${p.dueDate ? ` · due ${p.dueDate}` : ""}`,
                trailing: (
                  <>
                    <Money amount={p.amount} currency={p.currency} />
                    <PaymentStatusPill status={p.status} kind={p.kind} />
                  </>
                ),
              }))}
            />
          )}
          <SectionButton href="/editor/earnings">Earnings</SectionButton>
        </CardContent>
      </Card>
    </>
  );
}
