import type { ActivityItem } from "@/components/workspace/activity-list";

import {
  formatAmount,
  formatDay,
  isClosedStatus,
  isPaymentDue,
  milestoneKindLabel,
} from "./constants";
import type { ClientMilestone, ClientPaymentInfo, ClientRequestRow } from "./schemas";
import { clientProjectHref } from "./sections";

// Pure helpers for the client dashboard and lists (UX-3). Inputs are the client-safe projections
// only (client_list_projects, client_get_payment_info, client_list_requests); nothing is stored,
// so there is no "since your last visit" figure.

type ProjectRow = {
  id: string;
  title: string;
  client_status: string;
  last_update_at: string | null;
};

/** Requests still with the studio (sent, or being reviewed). */
export function isRequestAwaitingStudio(key: string): boolean {
  return key === "received" || key === "in_review";
}

export type PaymentToMake = ClientMilestone & { project_id: string; title: string };

/** Ids of the client's cancelled projects (their open invoices are not payments to make). */
export function cancelledProjectIds(
  projects: Pick<ProjectRow, "id" | "client_status">[],
): Set<string> {
  return new Set(projects.filter((p) => p.client_status === "cancelled").map((p) => p.id));
}

/**
 * Invoiced, unpaid payments across projects: soonest due first, undated ones last. Payments of a
 * cancelled project are left out: the studio settles those and confirms what is owed (see
 * clientNextStep); the project's Payments section still lists them as they stand.
 */
export function paymentsToMake(
  info: ClientPaymentInfo,
  cancelled: ReadonlySet<string>,
): PaymentToMake[] {
  return info.projects
    .filter((p) => !cancelled.has(p.project_id))
    .flatMap((p) =>
      p.milestones
        .filter((m) => isPaymentDue(m.payment_status))
        .map((m) => ({ ...m, project_id: p.project_id, title: p.title })),
    )
    .sort((a, b) => {
      if (a.due_date && b.due_date) return a.due_date.localeCompare(b.due_date) || a.seq - b.seq;
      if (a.due_date) return -1;
      if (b.due_date) return 1;
      return a.title.localeCompare(b.title) || a.seq - b.seq;
    });
}

/** One "Payments to make" row (dashboard and Payments page): opens the project's Payments. */
export function paymentToMakeItem(m: PaymentToMake): ActivityItem {
  return {
    id: m.id,
    label: m.title,
    meta: `${milestoneKindLabel(m.kind)}: ${formatAmount(m.amount, m.currency)}`,
    time: m.due_date ? `Due ${formatDay(m.due_date)}` : "Awaiting payment",
    href: clientProjectHref(m.project_id, "payments"),
  };
}

/** Days from `today` (YYYY-MM-DD) to `date` (YYYY-MM-DD); negative when past. */
export function daysUntil(date: string, today: string): number {
  const toUtc = (d: string) => {
    const [y, m, day] = d.slice(0, 10).split("-").map(Number);
    return Date.UTC(y, m - 1, day);
  };
  return Math.round((toUtc(date) - toUtc(today)) / 86_400_000);
}

/** Payments due within `days` days of today or already overdue (the "due soon or overdue" hint). */
export function dueSoonCount(payments: PaymentToMake[], today: string, days = 14): number {
  return payments.filter((p) => p.due_date !== null && daysUntil(p.due_date, today) <= days).length;
}

/** Projects with a published update, newest update first (at most `limit`). */
export function recentlyUpdated<P extends ProjectRow>(projects: P[], limit = 5): P[] {
  return projects
    .filter((p) => p.last_update_at !== null)
    .sort((a, b) => (b.last_update_at ?? "").localeCompare(a.last_update_at ?? ""))
    .slice(0, limit);
}

/** Projects split into in progress and finished (completed or cancelled), order kept. */
export function splitProjects<P extends ProjectRow>(
  projects: P[],
): { inProgress: P[]; finished: P[] } {
  return {
    inProgress: projects.filter((p) => !isClosedStatus(p.client_status)),
    finished: projects.filter((p) => isClosedStatus(p.client_status)),
  };
}

export type ClientCard = {
  key: "payments" | "projects" | "requests";
  count: number;
  label: string;
  hint?: string;
  href: string;
  actionLabel: string;
  owner: "you" | "studio";
};

/**
 * The dashboard's "at a glance" cards. Each count equals the rows of the list its button opens
 * (payments to make: the "To pay" list on Payments; in progress: that group on My projects;
 * awaiting the studio: those requests on My requests). Sorted: your waiting cards, then the
 * studio's, then empty ones.
 */
export function clientDashboardCards(input: {
  projects: ProjectRow[];
  payments: ClientPaymentInfo;
  requests: Pick<ClientRequestRow, "request_status">[];
  today: string;
}): ClientCard[] {
  const toPay = paymentsToMake(input.payments, cancelledProjectIds(input.projects));
  const soon = dueSoonCount(toPay, input.today);
  const inProgress = splitProjects(input.projects).inProgress.length;
  const awaiting = input.requests.filter((r) => isRequestAwaitingStudio(r.request_status)).length;

  const cards: ClientCard[] = [
    {
      key: "payments",
      count: toPay.length,
      label: "Payments to make",
      hint: soon > 0 ? `${soon} due soon or overdue` : undefined,
      href: "/client/payments",
      actionLabel: "See payments",
      owner: "you",
    },
    {
      key: "projects",
      count: inProgress,
      label: "Projects in progress",
      href: "/client/projects",
      actionLabel: "See my projects",
      owner: "studio",
    },
    {
      key: "requests",
      count: awaiting,
      label: "Requests awaiting the studio",
      href: "/client/requests",
      actionLabel: "See my requests",
      owner: "studio",
    },
  ];
  const rank = (c: ClientCard) => (c.count === 0 ? 2 : c.owner === "you" ? 0 : 1);
  // Array.prototype.sort is stable, so equal ranks keep the order above.
  return [...cards].sort((a, b) => rank(a) - rank(b));
}

// The studio's time zone (the same "today" the editor dashboard uses for overdue dates).
const STUDIO_DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Colombo" });

/** Today's date (YYYY-MM-DD) in the studio's time zone. */
export function studioToday(now: Date = new Date()): string {
  return STUDIO_DAY.format(now);
}
