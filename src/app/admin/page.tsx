import {
  BadgeCheck,
  Banknote,
  ClipboardCheck,
  FolderLock,
  Inbox,
  MessageSquare,
  Receipt,
  TriangleAlert,
  UserPlus,
  type LucideIcon,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { Loading } from "@/components/auth-shell";
import { EmptyState } from "@/components/empty-state";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ActionCard, StatTile } from "@/components/workspace/action-card";
import { ActivityList } from "@/components/workspace/activity-list";
import { PageHeader } from "@/components/workspace/page-header";
import {
  attentionCards,
  attentionTotal,
  type AttentionIcon,
} from "@/features/admin-dashboard/cards";
import { getAttentionCounts } from "@/features/admin-dashboard/queries";
import { formatDateTime } from "@/features/applications/components/status-badge";
import { runTimedRules } from "@/features/billing/timed-rules";
import { BarChart, MetricCard } from "@/features/metrics/components/metric-charts";
import {
  APPLICATION_LABEL,
  APPLICATION_ORDER,
  barsFor,
  formatAmount,
  formatHours,
  formatRate,
  INQUIRY_LABEL,
  INQUIRY_ORDER,
  PROJECT_LABEL,
  PROJECT_ORDER,
} from "@/features/metrics/constants";
import { getDashboardMetrics } from "@/features/metrics/queries";
import { PROJECT_SECTION_LABEL, projectSectionForAction } from "@/features/projects/sections";
import { activityEntityHref, activityLabel, entityTypeLabel } from "@/lib/activity-labels";
import { requireAdmin, type EditorAccessStatus } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Admin · EDITSTATION" };

const STATUSES: EditorAccessStatus[] = ["none", "active", "suspended", "revoked"];
const STATUS_LABEL: Record<EditorAccessStatus, string> = {
  none: "Applicants (no access)",
  active: "Active editors",
  suspended: "Suspended",
  revoked: "Revoked",
};

const ICON: Record<AttentionIcon, LucideIcon> = {
  inquiries: Inbox,
  applications: UserPlus,
  verify: BadgeCheck,
  overdue: TriangleAlert,
  submissions: ClipboardCheck,
  comments: MessageSquare,
  approve: Receipt,
  send: Banknote,
  access: FolderLock,
};

// Own Suspense boundary: per-request data must not block navigation into this page.
export default function AdminPage() {
  return (
    <Suspense fallback={<Loading />}>
      <AdminContent />
    </Suspense>
  );
}

async function AdminContent() {
  const access = await requireAdmin();
  // Timed rules first (Phase 12C auto-hold), so the figures below include any hold it applied.
  await runTimedRules();
  const supabase = await createClient();

  // Everything goes through RLS: it returns rows only because this session is an admin with MFA
  // (private.is_admin()).
  const [attention, metrics, editors, logs] = await Promise.all([
    getAttentionCounts(),
    getDashboardMetrics(),
    supabase.from("editor_profiles").select("access_status"),
    supabase
      .from("activity_logs")
      .select("id, action, entity_type, entity_id, created_at")
      .order("created_at", { ascending: false })
      .limit(8),
  ]);
  if (editors.error) throw editors.error;
  if (logs.error) throw logs.error;

  const counts = Object.fromEntries(STATUSES.map((s) => [s, 0])) as Record<
    EditorAccessStatus,
    number
  >;
  for (const row of editors.data) counts[row.access_status] += 1;
  const cards = attentionCards(attention);
  const total = attentionTotal(attention);

  return (
    <main className="mx-auto grid w-full max-w-5xl min-w-0 gap-8 px-4 py-10">
      <PageHeader
        title="Admin overview"
        subtitle={access.email ?? undefined}
        primaryAction={
          <Link
            href="/admin/projects/new"
            className={cn(buttonVariants({ size: "lg" }), "min-h-11 w-full px-4 sm:w-auto")}
          >
            New project
          </Link>
        }
        secondaryActions={
          <Link
            href="/admin/projects"
            className={cn(
              buttonVariants({ variant: "outline", size: "lg" }),
              "min-h-11 w-full px-4 sm:w-auto",
            )}
          >
            All projects
          </Link>
        }
      />

      <section aria-labelledby="attention" className="grid gap-4">
        <div className="grid gap-1">
          <h2 id="attention" className="text-lg font-semibold">
            Needs your attention
          </h2>
          <p className="text-muted-foreground text-sm">
            {total === 0
              ? "Nothing is waiting for you right now."
              : `${total} ${total === 1 ? "item is" : "items are"} waiting. Each button opens the matching list.`}
          </p>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {cards.map((card) => {
            const Icon = ICON[card.icon];
            return (
              <ActionCard
                key={card.key}
                count={card.count}
                display={card.display}
                label={card.label}
                hint={card.hint}
                href={card.href}
                actionLabel={card.actionLabel}
                icon={<Icon />}
              />
            );
          })}
        </div>
      </section>

      <section aria-labelledby="recent-activity" className="grid gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="recent-activity" className="text-lg font-semibold">
            Recent activity
          </h2>
          <Link
            href="/admin/activity"
            className={cn(buttonVariants({ variant: "outline" }), "min-h-11 sm:min-h-9")}
          >
            View all activity
          </Link>
        </div>
        <Card>
          <CardContent>
            {logs.data.length === 0 ? (
              <EmptyState title="No activity yet">
                Changes to applications, inquiries, projects and payments are logged here.
              </EmptyState>
            ) : (
              <ActivityList
                label="Latest changes"
                items={logs.data.map((log) => {
                  const project = log.entity_type === "project";
                  return {
                    id: String(log.id),
                    label: activityLabel(log.action),
                    meta: project
                      ? `Project · ${PROJECT_SECTION_LABEL[projectSectionForAction(log.action)]}`
                      : entityTypeLabel(log.entity_type),
                    time: formatDateTime(log.created_at),
                    href: activityEntityHref(log.entity_type, log.entity_id, log.action),
                  };
                })}
              />
            )}
          </CardContent>
        </Card>
      </section>

      <section aria-labelledby="editors" className="grid gap-4">
        <h2 id="editors" className="text-lg font-semibold">
          Editors
        </h2>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          {STATUSES.map((status) => (
            <StatTile key={status} value={counts[status]} label={STATUS_LABEL[status]} />
          ))}
        </div>
      </section>

      <section aria-labelledby="pilot-metrics" className="grid gap-4">
        <h2 id="pilot-metrics" className="text-lg font-semibold">
          Pilot metrics
        </h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <MetricCard
            label="Inquiry conversion"
            value={formatRate(metrics.inquiries.conversion_rate)}
            hint="Converted inquiries out of all non-spam inquiries."
          />
          <MetricCard
            label="On-time submissions"
            value={formatRate(metrics.delivery.on_time_rate)}
            hint={`${metrics.delivery.submissions} submissions; target 90%.`}
          />
          <MetricCard
            label="First-submission approval"
            value={formatRate(metrics.delivery.first_submission_approval_rate)}
            hint="Reviewed first versions approved; target 70%."
          />
          <MetricCard
            label="Client revision rounds"
            value={metrics.revisions.average_client_rounds ?? "—"}
            hint="Average per project with a submission."
          />
          <MetricCard
            label="Time to assignment"
            value={formatHours(metrics.assignments.median_hours_to_assignment)}
            hint="Median from project creation to confirmed editor."
          />
          <MetricCard
            label="Turnaround"
            value={formatHours(metrics.delivery.median_hours_to_first_submission)}
            hint="Median from confirmation to first submission."
          />
          <MetricCard
            label="Offer acceptance"
            value={formatRate(metrics.assignments.acceptance_rate)}
            hint={`Counteroffers on ${formatRate(metrics.assignments.counteroffer_rate)} of ${metrics.assignments.offers} offers.`}
          />
          <MetricCard
            label="Editor-caused corrections"
            value={metrics.revisions.editor_corrections}
            hint={`Scope changes: ${metrics.revisions.scope_changes}.`}
          />
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <BarChart
            title="Inquiries by status"
            bars={barsFor(metrics.inquiries.by_status, INQUIRY_ORDER, INQUIRY_LABEL)}
          />
          <BarChart
            title="Applications by status"
            bars={barsFor(metrics.applications.by_status, APPLICATION_ORDER, APPLICATION_LABEL)}
          />
          <BarChart
            title="Projects by status"
            bars={barsFor(metrics.projects.by_status, PROJECT_ORDER, PROJECT_LABEL)}
          />
          <Card>
            <CardHeader>
              <CardTitle>Editor payments</CardTitle>
            </CardHeader>
            <CardContent>
              {metrics.payments.length === 0 ? (
                <EmptyState title="No payment records yet">
                  Records are created when an assignment is confirmed.
                </EmptyState>
              ) : (
                <dl className="grid gap-3 text-sm">
                  {metrics.payments.map((p) => (
                    <div key={p.currency} className="grid gap-1">
                      <div className="flex flex-wrap justify-between gap-2">
                        <dt className="text-muted-foreground">
                          Outstanding ({p.outstanding_count})
                        </dt>
                        <dd className="font-medium tabular-nums">
                          {formatAmount(p.outstanding, p.currency)}
                        </dd>
                      </div>
                      <div className="flex flex-wrap justify-between gap-2">
                        <dt className="text-muted-foreground">Committed, not yet due</dt>
                        <dd className="tabular-nums">{formatAmount(p.not_due, p.currency)}</dd>
                      </div>
                      <div className="flex flex-wrap justify-between gap-2">
                        <dt className="text-muted-foreground">Paid (net of reversals)</dt>
                        <dd className="tabular-nums">{formatAmount(p.paid, p.currency)}</dd>
                      </div>
                    </div>
                  ))}
                </dl>
              )}
              <Link
                href="/admin/earnings"
                className={cn(buttonVariants({ variant: "outline" }), "mt-3 min-h-11 sm:min-h-9")}
              >
                Open earnings
              </Link>
            </CardContent>
          </Card>
        </div>
      </section>
    </main>
  );
}
