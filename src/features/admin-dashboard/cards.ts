import { ATTENTION_LIST_CAP } from "@/features/projects/constants";

// The admin dashboard "Needs your attention" queue (UX-1). Pure: counts in, cards out. Every card
// opens a list that is already filtered to exactly what it counts.

export type AttentionCounts = {
  newInquiries: number;
  applications: number;
  clientPaymentsToVerify: number;
  clientPaymentsOverdue: number;
  submissionsToReview: number;
  reviewComments: number;
  editorPaymentsToApprove: number;
  editorPaymentsToSend: number;
  editorPaymentsOverdue: number;
  accessReviews: number;
};

export type AttentionIcon =
  | "inquiries"
  | "applications"
  | "verify"
  | "overdue"
  | "submissions"
  | "comments"
  | "approve"
  | "send"
  | "access";

export type AttentionCard = {
  key: keyof AttentionCounts;
  count: number;
  /** The count as shown: capped lists show "100+". */
  display: string;
  label: string;
  hint?: string;
  href: string;
  actionLabel: string;
  icon: AttentionIcon;
};

/** The moderation queue the review comments card opens (comments awaiting moderation). */
export const REVIEW_QUEUE_HREF = "/admin/reviews";

export function attentionCards(c: AttentionCounts): AttentionCard[] {
  const cards: Omit<AttentionCard, "display">[] = [
    {
      key: "newInquiries",
      count: c.newInquiries,
      label: "New client inquiries",
      hint: "Not looked at yet",
      href: "/admin/inquiries?filter=new",
      actionLabel: "Review inquiries",
      icon: "inquiries",
    },
    {
      key: "applications",
      count: c.applications,
      label: "Editor applications to review",
      hint: "Submitted, in review or waiting on a reply",
      href: "/admin/applications?filter=open",
      actionLabel: "Review applications",
      icon: "applications",
    },
    {
      key: "clientPaymentsToVerify",
      count: c.clientPaymentsToVerify,
      label: "Client payments to verify",
      hint: "Projects with a transfer recorded, not verified",
      href: "/admin/projects?filter=to_verify",
      actionLabel: "Verify payments",
      icon: "verify",
    },
    {
      key: "submissionsToReview",
      count: c.submissionsToReview,
      label: "Submissions waiting for review",
      href: "/admin/projects?filter=in_review",
      actionLabel: "Review submissions",
      icon: "submissions",
    },
    {
      key: "reviewComments",
      count: c.reviewComments,
      label: "Review comments to moderate",
      hint: "Client video comments waiting for approval",
      href: REVIEW_QUEUE_HREF,
      actionLabel: "Moderate comments",
      icon: "comments",
    },
    {
      key: "clientPaymentsOverdue",
      count: c.clientPaymentsOverdue,
      label: "Client payments overdue",
      hint: "Projects past a due date without verified money",
      href: "/admin/projects?filter=client_overdue",
      actionLabel: "Chase payments",
      icon: "overdue",
    },
    {
      key: "editorPaymentsToApprove",
      count: c.editorPaymentsToApprove,
      label: "Editor payments to approve",
      href: "/admin/earnings?status=pending_approval",
      actionLabel: "Approve payments",
      icon: "approve",
    },
    {
      key: "editorPaymentsToSend",
      count: c.editorPaymentsToSend,
      label: "Editor payments to send",
      hint:
        c.editorPaymentsOverdue > 0
          ? `${c.editorPaymentsOverdue} past the due date`
          : "Approved, not paid yet",
      href: "/admin/earnings?status=approved",
      actionLabel: "Send payments",
      icon: "send",
    },
    {
      key: "accessReviews",
      count: c.accessReviews,
      label: "Folder access to take back",
      hint: "Shares that should be removed",
      href: "/admin/access-review",
      actionLabel: "Open access review",
      icon: "access",
    },
  ];
  // Waiting items first; the order inside each group stays fixed so the grid does not jump.
  return [...cards.filter((x) => x.count > 0), ...cards.filter((x) => x.count === 0)].map((x) => ({
    ...x,
    display: displayCount(x.key, x.count),
  }));
}

/** Project-list queues are capped: more than the cap reads "100+" (the list shows the first 100). */
const CAPPED: readonly (keyof AttentionCounts)[] = [
  "clientPaymentsToVerify",
  "clientPaymentsOverdue",
];

export function displayCount(key: keyof AttentionCounts, count: number): string {
  return CAPPED.includes(key) && count > ATTENTION_LIST_CAP
    ? `${ATTENTION_LIST_CAP}+`
    : String(count);
}

/** Total items waiting, for the heading. */
export function attentionTotal(c: AttentionCounts): number {
  return attentionCards(c).reduce((sum, x) => sum + x.count, 0);
}
