import { projectSectionHref } from "@/features/projects/sections";
import { editorProjectHref } from "@/features/workspace/sections";
import type { Database } from "@/lib/supabase/database.types";

export type NotificationKind = Database["public"]["Enums"]["notification_kind"];

export type NotificationRow = {
  id: string;
  kind: NotificationKind;
  entity_type: string;
  entity_id: string;
  title: string;
  body: string;
  created_at: string;
  read_at: string | null;
};

/**
 * Where a notification leads. The kind decides the area (each kind has exactly one audience, see
 * the Phase 10 migration); the target page still enforces access on its own.
 */
export function notificationHref(n: Pick<NotificationRow, "kind" | "entity_id">): string {
  switch (n.kind) {
    case "inquiry_new":
      return `/admin/inquiries/${n.entity_id}`;
    case "application_new":
    case "applicant_response":
      return `/admin/applications/${n.entity_id}`;
    // Admin project workspace (UX-1): each kind opens the section that holds its next action.
    case "counteroffer":
    case "asset_inaccessible":
    case "interest_registered":
      return projectSectionHref(n.entity_id, "editor");
    case "submission":
      return projectSectionHref(n.entity_id, "submissions");
    // New client review comments are moderated on the project's Video review page.
    case "review_comment_new":
      return projectSectionHref(n.entity_id, "review");
    case "project_auto_held":
    case "adjustment_answered":
      return projectSectionHref(n.entity_id, "pay");
    case "application_decision":
    case "application_request":
      return "/apply";
    // Editor project workspace (UX-2): each kind opens the section that holds its next action.
    case "invitation":
    // The chosen editor answers the offer on the project's overview.
    case "opportunity_selected":
      return editorProjectHref(n.entity_id);
    // Confirmed: the start checklist (confirm the brief) is on the Brief section.
    case "assignment_confirmed":
      return editorProjectHref(n.entity_id, "brief");
    case "revision_requested":
      return editorProjectHref(n.entity_id, "feedback");
    // Not chosen: the entity is the opportunity, which the editor sees only on this page.
    case "opportunity_not_selected":
      return "/editor/opportunities";
    case "payment_paid":
    // Offers are answered on the earnings page (also for a cancelled project the editor no
    // longer sees) and on the project page.
    case "adjustment_offered":
      return "/editor/earnings";
    case "late_balance_payable":
      return `/admin/earnings/${n.entity_id}`;
    // The earnings page filtered to the editor shows their payout card.
    case "payout_details_changed":
      return `/admin/earnings?editor=${n.entity_id}`;
  }
}

/** Badge text for the bell; large counts are capped so the badge stays small. */
export function unreadBadge(count: number): string | null {
  if (count <= 0) return null;
  return count > 99 ? "99+" : String(count);
}
