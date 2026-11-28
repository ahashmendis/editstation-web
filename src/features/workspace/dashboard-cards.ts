// The editor dashboard "What to do next" grid (UX-2). Pure: counts in, cards out. Each card opens
// a list filtered to exactly what it counts. Cards where the editor has work waiting come first,
// then cards waiting on the studio, then empty cards; the order inside each group is fixed so the
// grid does not jump.

import { STEP_FILTER_KEYS, outstandingPayments, type ProjectListRow } from "./model";
import type { EditorNextStepKey } from "./next-step";
import type { EditorWorkspace } from "./queries";

export type EditorDashboardCounts = {
  offers: number;
  payOffers: number;
  briefs: number;
  toSubmit: number;
  revisions: number;
  revisionsWaiting: number;
  inReview: number;
  payments: number;
  unread: number;
};

export type EditorCardIcon =
  | "offers"
  | "pay_offers"
  | "briefs"
  | "submit"
  | "revisions"
  | "revisions_waiting"
  | "review"
  | "payments"
  | "notifications";

export type EditorDashboardCard = {
  key: keyof EditorDashboardCounts;
  count: number;
  label: string;
  hint?: string;
  href: string;
  actionLabel: string;
  /** Who moves next on these items: the editor, or the studio (the editor only follows). */
  owner: "you" | "studio";
  icon: EditorCardIcon;
};

type RowWithQueueStep = ProjectListRow & { queueStep: { key: EditorNextStepKey } };

/**
 * Counts from the editor's own workspace rows and notifications. Project queues count the row's
 * queue step (`editorQueueStep`), so a waiting pay offer (its own card) never hides a brief to
 * confirm or work to submit on the same project; each count equals its list filter.
 */
export function editorDashboardCounts(input: {
  rows: readonly RowWithQueueStep[];
  payments: EditorWorkspace["payments"];
  openPayOffers: number;
  unread: number;
}): EditorDashboardCounts {
  const withKey = (keys: readonly string[]) =>
    input.rows.filter((r) => keys.includes(r.queueStep.key)).length;
  return {
    offers: withKey(STEP_FILTER_KEYS.to_reply),
    payOffers: input.openPayOffers,
    briefs: withKey(STEP_FILTER_KEYS.to_confirm),
    toSubmit: withKey(STEP_FILTER_KEYS.to_submit),
    revisions: withKey(STEP_FILTER_KEYS.to_revise),
    revisionsWaiting: withKey(STEP_FILTER_KEYS.revision_waiting),
    inReview: input.rows.filter((r) => r.stage === "in_review").length,
    payments: outstandingPayments(input.payments).length,
    unread: input.unread,
  };
}

export function editorDashboardCards(c: EditorDashboardCounts): EditorDashboardCard[] {
  const cards: EditorDashboardCard[] = [
    {
      key: "offers",
      count: c.offers,
      label: "Offers waiting for your reply",
      hint: "Accept, decline or propose an amount",
      href: "/editor/projects?filter=to_reply",
      actionLabel: "Answer offers",
      owner: "you",
      icon: "offers",
    },
    {
      key: "briefs",
      count: c.briefs,
      label: "Briefs to confirm",
      hint: "Confirm the brief, send an interpretation or start work",
      href: "/editor/projects?filter=to_confirm",
      actionLabel: "Confirm briefs",
      owner: "you",
      icon: "briefs",
    },
    {
      key: "toSubmit",
      count: c.toSubmit,
      label: "Work to submit",
      hint: "First versions and revised versions",
      href: "/editor/projects?filter=to_submit",
      actionLabel: "Submit work",
      owner: "you",
      icon: "submit",
    },
    {
      key: "revisions",
      count: c.revisions,
      label: "Change requests to act on",
      hint: "Acknowledge or start the requested changes",
      href: "/editor/projects?filter=to_revise",
      actionLabel: "See change requests",
      owner: "you",
      icon: "revisions",
    },
    {
      key: "revisionsWaiting",
      count: c.revisionsWaiting,
      label: "Change requests waiting on the studio",
      hint: "Extra pay or scope approval first, or a review being discussed",
      href: "/editor/projects?filter=revision_waiting",
      actionLabel: "View these projects",
      owner: "studio",
      icon: "revisions_waiting",
    },
    {
      key: "payOffers",
      count: c.payOffers,
      label: "Extra pay offers to answer",
      hint: "Agreed before the extra work begins",
      href: "/editor/earnings",
      actionLabel: "Answer pay offers",
      owner: "you",
      icon: "pay_offers",
    },
    {
      key: "unread",
      count: c.unread,
      label: "Unread notifications",
      href: "/notifications",
      actionLabel: "Read notifications",
      owner: "you",
      icon: "notifications",
    },
    {
      key: "inReview",
      count: c.inReview,
      label: "Submissions in review",
      hint: "The studio is reviewing these",
      href: "/editor/projects?filter=in_review",
      actionLabel: "View submissions",
      owner: "studio",
      icon: "review",
    },
    {
      key: "payments",
      count: c.payments,
      label: "Pay milestones to follow",
      hint: "Your pay not paid yet",
      href: "/editor/earnings",
      actionLabel: "View earnings",
      owner: "studio",
      icon: "payments",
    },
  ];
  return [
    ...cards.filter((x) => x.count > 0 && x.owner === "you"),
    ...cards.filter((x) => x.count > 0 && x.owner === "studio"),
    ...cards.filter((x) => x.count === 0),
  ];
}

/** Items where the editor moves next, for the heading. */
export function editorWorkWaiting(c: EditorDashboardCounts): number {
  return editorDashboardCards(c)
    .filter((x) => x.owner === "you")
    .reduce((sum, x) => sum + x.count, 0);
}
