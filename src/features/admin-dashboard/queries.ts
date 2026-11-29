import "server-only";

import { OPEN_STATUSES } from "@/features/applications/constants";
import { businessToday } from "@/features/billing/constants";
import { getBusinessTimezone } from "@/features/billing/queries";
import { countNewInquiries } from "@/features/inquiries/queries";
import { countAttentionProjects } from "@/features/projects/queries";
import { countAwaitingModeration } from "@/features/review/queries";
import { createClient } from "@/lib/supabase/server";

import type { AttentionCounts } from "./cards";

/**
 * Counts for the "Needs your attention" queue. Only existing tables, RLS and admin functions
 * (everything returns rows only to an MFA-verified admin). Review comments count what the
 * /admin/reviews queue shows as awaiting moderation (admin_count_review_queue, count only).
 */
export async function getAttentionCounts(): Promise<AttentionCounts> {
  const supabase = await createClient();
  const today = businessToday(await getBusinessTimezone());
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
    // Same source as the /admin/reviews queue the card opens (Phase 3a).
    countAwaitingModeration(),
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
