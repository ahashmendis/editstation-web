import { FolderKanban, Inbox, Receipt, type LucideIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { Loading } from "@/components/auth-shell";
import { buttonVariants } from "@/components/ui/button";
import { ActionCard } from "@/components/workspace/action-card";
import { ActivityList } from "@/components/workspace/activity-list";
import { WorkspaceEmptyState } from "@/components/workspace/empty-state";
import { PageHeader } from "@/components/workspace/page-header";
import { RowCard } from "@/components/workspace/row-card";
import { formatDateTime } from "@/features/applications/components/status-badge";
import { ClientStatusChip } from "@/features/client-area/components/client-ui";
import {
  cancelledProjectIds,
  clientDashboardCards,
  paymentsToMake,
  paymentToMakeItem,
  recentlyUpdated,
  splitProjects,
  studioToday,
  type ClientCard,
} from "@/features/client-area/dashboard";
import {
  getClientPaymentInfo,
  listClientProjects,
  listClientRequests,
} from "@/features/client-area/queries";
import { CLIENT_NEW_PROJECT_HREF, clientProjectHref } from "@/features/client-area/sections";
import { requireClient } from "@/lib/auth/access";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Overview · Client · EDITSTATION" };

const ICON: Record<ClientCard["key"], LucideIcon> = {
  payments: Receipt,
  projects: FolderKanban,
  requests: Inbox,
};

export default function ClientOverviewPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Overview />
    </Suspense>
  );
}

// Client dashboard (UX-3): what needs the client, at a glance. Every figure comes from the
// client_* functions (client-safe projections); nothing is stored, so there is no "since your last
// visit" figure.
async function Overview() {
  await requireClient();
  const [projects, payments, requests] = await Promise.all([
    listClientProjects(),
    getClientPaymentInfo(),
    listClientRequests(),
  ]);
  const cards = clientDashboardCards({ projects, payments, requests, today: studioToday() });
  const toPay = paymentsToMake(payments, cancelledProjectIds(projects));
  const { inProgress } = splitProjects(projects);
  const updated = recentlyUpdated(projects);

  return (
    <main className="mx-auto grid w-full max-w-4xl min-w-0 gap-8 px-4 py-10">
      <PageHeader
        title="Overview"
        subtitle="Your projects with the studio at a glance."
        primaryAction={
          <Link
            href={CLIENT_NEW_PROJECT_HREF}
            className={cn(buttonVariants({ size: "lg" }), "min-h-11 w-full sm:w-auto")}
          >
            Start a new project
          </Link>
        }
      />

      <section aria-labelledby="glance" className="grid gap-3">
        <h2 id="glance" className="text-lg font-semibold">
          Your projects at a glance
        </h2>
        <div className="grid gap-4 sm:grid-cols-3">
          {cards.map((c) => {
            const Icon = ICON[c.key];
            return (
              <ActionCard
                key={c.key}
                count={c.count}
                label={c.label}
                hint={c.hint}
                href={c.href}
                actionLabel={c.actionLabel}
                owner={c.owner}
                icon={<Icon />}
              />
            );
          })}
        </div>
      </section>

      {toPay.length > 0 ? (
        <section aria-labelledby="to-pay" className="grid gap-3">
          <h2 id="to-pay" className="text-lg font-semibold">
            Payments to make
          </h2>
          <ActivityList label="Payments to make" items={toPay.map(paymentToMakeItem)} />
        </section>
      ) : null}

      <section aria-labelledby="in-progress" className="grid gap-3">
        <h2 id="in-progress" className="text-lg font-semibold">
          Projects in progress
        </h2>
        {inProgress.length === 0 ? (
          <WorkspaceEmptyState
            title="No projects in progress"
            action={{ href: "/client/projects", label: "See all projects" }}
          >
            When the studio starts a project for you, it appears here. To ask for a new one, use
            Start a new project.
          </WorkspaceEmptyState>
        ) : (
          <ul className="grid gap-3">
            {inProgress.map((p) => (
              <li key={p.id}>
                <RowCard
                  href={clientProjectHref(p.id)}
                  title={p.title}
                  meta={
                    p.last_update_at
                      ? `Last update ${formatDateTime(p.last_update_at)}`
                      : "No updates yet"
                  }
                  chips={<ClientStatusChip status={p.client_status} />}
                  actionLabel="Open project"
                />
              </li>
            ))}
          </ul>
        )}
      </section>

      {updated.length > 0 ? (
        <section aria-labelledby="recent-updates" className="grid gap-3">
          <h2 id="recent-updates" className="text-lg font-semibold">
            Recent updates
          </h2>
          <ActivityList
            label="Recent updates"
            items={updated.map((p) => ({
              id: p.id,
              label: p.title,
              meta: "Latest update from the studio",
              time: formatDateTime(p.last_update_at),
              href: clientProjectHref(p.id, "updates"),
            }))}
          />
        </section>
      ) : null}
    </main>
  );
}
