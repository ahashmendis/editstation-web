import "server-only";

import { OPEN_STATUSES } from "@/features/applications/constants";
import { businessToday } from "@/features/billing/constants";
import { getBusinessTimezone } from "@/features/billing/queries";
import { countNewInquiries } from "@/features/inquiries/queries";
import { countAttentionProjects } from "@/features/projects/queries";
import { createClient } from "@/lib/supabase/server";

import { activityPeriodStart } from "@/lib/activity-period";

import { REVIEW_COMMENT_PERIOD, type AttentionCounts } from "./cards";

/**
 * Counts for the "Needs your attention" queue. Only existing tables, RLS and admin functions
 * (everything returns rows only to an MFA-verified admin); no new database function.
 */
export async function getAttentionCounts(): Promise<AttentionCounts> {
  const supabase = await createClient();
  const today = businessToday(await getBusinessTimezone());
  // Same window as the activity list the card opens (?since=7d).
  const since = activityPeriodStart(REVIEW_COMMENT_PERIOD)!;
  const count = async (query: PromiseLike<{ count: number | null; error: unknown }>) => {
    const { count: n, error } = await query;
    if (error) throw error;
    return n ?? 0;
  };
  const head = { count: "exact" as const, head: true };

  const [
    newInquiries,
    applications,
    clientPaymentsToVerify,
    clientPaymentsOverdue,
    submissionsToReview,
    reviewComments,
    editorPaymentsToApprove,
    editorPaymentsToSend,
    editorPaymentsOverdue,
    revocations,
  ] = await Promise.all([
    countNewInquiries(),
    count(supabase.from("editor_applications").select("id", head).in("status", OPEN_STATUSES)),
    countAttentionProjects("to_verify"),
    countAttentionProjects("client_overdue"),
    countAttentionProjects("in_review"),
    count(
      supabase
        .from("activity_logs")
        .select("id", head)
        .eq("action", "review.comment_added")
        .gte("created_at", since),
    ),
    count(
      supabase
        .from("payments")
        .select("id", head)
        .eq("kind", "assignment")
        .eq("status", "pending_approval"),
    ),
    count(
      supabase
        .from("payments")
        .select("id", head)
        .eq("kind", "assignment")
        .eq("status", "approved"),
    ),
    count(
      supabase
        .from("payments")
        .select("id", head)
        .eq("kind", "assignment")
        .eq("status", "approved")
        .lt("due_date", today),
    ),
    supabase.rpc("admin_pending_revocations"),
  ]);
  if (revocations.error) throw revocations.error;

  return {
    newInquiries,
    applications,
    clientPaymentsToVerify,
    clientPaymentsOverdue,
    submissionsToReview,
    reviewComments,
    editorPaymentsToApprove,
    editorPaymentsToSend,
    editorPaymentsOverdue,
    accessReviews: (revocations.data ?? []).length,
  };
}
