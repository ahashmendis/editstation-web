import {
  Bell,
  ClipboardCheck,
  FileCheck,
  Handshake,
  MessageSquareMore,
  MessageSquareWarning,
  Upload,
  Wallet,
  Coins,
  type LucideIcon,
} from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { Loading } from "@/components/auth-shell";
import { EmptyState } from "@/components/empty-state";
import { SignOutButton } from "@/components/sign-out-button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ActionCard } from "@/components/workspace/action-card";
import { PageHeader } from "@/components/workspace/page-header";
import { RowCard } from "@/components/workspace/row-card";
import { AssignmentPill } from "@/features/access/components/assignment-pill";
import { formatMoney } from "@/features/access/constants";
import { getEditorDashboard } from "@/features/access/queries";
import { countUnreadNotifications, listNotifications } from "@/features/notifications/queries";
import {
  BRIEF_TYPE_LABEL,
  PROJECT_STATUS_LABEL,
  type BriefType,
  type ProjectStatus,
} from "@/features/projects/constants";
import {
  editorDashboardCards,
  editorDashboardCounts,
  editorWorkWaiting,
  type EditorCardIcon,
} from "@/features/workspace/dashboard-cards";
import {
  QuickActions,
  RecentNotifications,
  WorkSummary,
} from "@/features/workspace/components/dashboard-sections";
import { getEditorWorkspace, type EditorWorkspace } from "@/features/workspace/queries";
import { editorProjectHref } from "@/features/workspace/sections";
import { withNextSteps, type RowWithStep } from "@/features/workspace/step-data";
import { requireActiveEditor } from "@/lib/auth/access";

export const metadata: Metadata = { title: "Editor dashboard · EDITSTATION" };

// "Today" for overdue deadlines, in the studio's time zone (same zone as the earnings figures).
const TODAY = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Colombo" });

const ICON: Record<EditorCardIcon, LucideIcon> = {
  offers: Handshake,
  pay_offers: Coins,
  briefs: FileCheck,
  submit: Upload,
  revisions: MessageSquareWarning,
  revisions_waiting: MessageSquareMore,
  review: ClipboardCheck,
  payments: Wallet,
  notifications: Bell,
};

// Own Suspense boundary: per-request data must not block navigation into this page.
export default function EditorPage() {
  return (
    <Suspense fallback={<Loading />}>
      <EditorContent />
    </Suspense>
  );
}

type ProjectCard = Awaited<ReturnType<typeof getEditorDashboard>>["opportunities"][number];

/** Invitations: each one is a whole-row target to the project's overview (reply there). */
function ProjectList({
  items,
  empty,
}: {
  items: ProjectCard[];
  empty: { title: string; body: string };
}) {
  if (items.length === 0) return <EmptyState title={empty.title}>{empty.body}</EmptyState>;
  return (
    <ul className="grid gap-3" aria-label="Opportunities">
      {items.map((p) => (
        <li key={p.id}>
          <RowCard
            href={editorProjectHref(p.id)}
            title={p.title}
            meta={
              <>
                {BRIEF_TYPE_LABEL[p.briefType as BriefType]}
                {p.deadline ? ` · Deadline ${p.deadline}` : ""}
                {p.status !== "open" && p.status !== "assigned"
                  ? ` · ${PROJECT_STATUS_LABEL[p.status as ProjectStatus]}`
                  : ""}
              </>
            }
            chips={p.offer ? <AssignmentPill status={p.offer.status} viewer="editor" /> : null}
            actionLabel="View opportunity"
          >
            {p.offer?.live ? (
              <p>
                Current offer:{" "}
                <strong className="tabular-nums">
                  {formatMoney(p.offer.amount, p.offer.currency)}
                </strong>
              </p>
            ) : p.offer ? (
              <p className="text-muted-foreground">
                This offer is closed. A new one will show here if the studio sends it.
              </p>
            ) : p.baseline ? (
              <p className="text-muted-foreground">
                Proposed pay: {formatMoney(p.baseline.amount, p.baseline.currency)}. Not agreed
                until you accept an offer.
              </p>
            ) : null}
          </RowCard>
        </li>
      ))}
    </ul>
  );
}

function WhatToDoNext({
  workspace,
  rows,
  openPayOffers,
  unread,
}: {
  workspace: EditorWorkspace;
  rows: RowWithStep[];
  openPayOffers: number;
  unread: number | null;
}) {
  const counts = editorDashboardCounts({
    rows,
    payments: workspace.payments,
    openPayOffers,
    unread: unread ?? 0,
  });
  const cards = editorDashboardCards(counts);
  const total = editorWorkWaiting(counts);
  return (
    <section aria-labelledby="what-next" className="grid gap-4">
      <div className="grid gap-1">
        <h2 id="what-next" className="text-lg font-semibold">
          What to do next
        </h2>
        <p className="text-muted-foreground text-sm">
          {total === 0
            ? "Nothing is waiting for you right now."
            : `${total} ${total === 1 ? "item is" : "items are"} waiting for you. Each button opens the matching list.`}
        </p>
        {unread === null ? (
          <p role="alert" className="text-sm">
            The unread count could not be loaded.
          </p>
        ) : null}
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {cards.map((card) => {
          const Icon = ICON[card.icon];
          return (
            <ActionCard
              key={card.key}
              count={card.count}
              label={card.label}
              hint={card.hint}
              href={card.href}
              actionLabel={card.actionLabel}
              owner={card.owner}
              icon={<Icon />}
            />
          );
        })}
      </div>
    </section>
  );
}

async function EditorContent() {
  const access = await requireActiveEditor();
  // The workspace summary and notifications fail on their own, without hiding the offers.
  const [{ opportunities, truncated, limit }, workspace, notifications, unread] = await Promise.all(
    [
      getEditorDashboard(),
      getEditorWorkspace().catch(() => null),
      listNotifications(5).catch(() => null),
      countUnreadNotifications().catch(() => null),
    ],
  );
  const steps = workspace ? await withNextSteps(workspace).catch(() => null) : null;

  return (
    <main className="mx-auto grid w-full max-w-5xl min-w-0 gap-8 px-4 py-10">
      <PageHeader
        title="Editor dashboard"
        subtitle={access.email ?? undefined}
        secondaryActions={<SignOutButton />}
      />
      <QuickActions />

      {workspace === null || steps === null ? (
        <Alert variant="destructive" role="alert">
          <AlertDescription>
            Your work summary could not be loaded. Reload the page to try again.
          </AlertDescription>
        </Alert>
      ) : (
        <WhatToDoNext
          workspace={workspace}
          rows={steps.rows}
          openPayOffers={steps.openPayOffers}
          unread={unread}
        />
      )}

      {truncated ? (
        <p className="text-muted-foreground text-sm">Showing the most recent {limit} projects.</p>
      ) : null}
      <Card>
        <CardHeader>
          <CardTitle>Opportunities</CardTitle>
          <CardDescription>
            Projects the studio has invited you to. Open one to see the summary and reply to an
            offer. Nothing starts until the pay is agreed and the studio confirms you.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ProjectList
            items={opportunities}
            empty={{
              title: "No opportunities right now",
              body: "When the studio invites you to a project, it will show up here.",
            }}
          />
        </CardContent>
      </Card>

      {workspace && steps ? (
        <WorkSummary workspace={workspace} rows={steps.rows} today={TODAY.format(new Date())} />
      ) : null}

      <RecentNotifications rows={notifications} />
    </main>
  );
}
