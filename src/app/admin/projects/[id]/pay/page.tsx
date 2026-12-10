import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { SectionLoading } from "@/components/workspace/section-loading";
import { getProjectAccessData } from "@/features/access/queries";
import {
  AdminExtraPayPanel,
  CancellationSettlementPanel,
} from "@/features/adjustments/components/panels";
import { getAdminAdjustmentData, previewSettlement } from "@/features/adjustments/queries";
import { ClientBillingPanel } from "@/features/billing/components/billing-panel";
import { getClientBilling } from "@/features/billing/queries";
import { TermsCard } from "@/features/projects/components/terms-card";
import { getProjectTerms } from "@/features/projects/queries";
import {
  isSettleable,
  projectFlags,
  workStarted,
  workingAssignments,
} from "@/features/projects/workspace";
import { requireProjectDetail, workspaceProjectId } from "@/features/projects/workspace-data";
import { getSubmissionData } from "@/features/submissions/queries";
import type { ProjectStatus } from "@/features/projects/constants";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Pay and billing · Project · Admin · EDITSTATION" };

// Pay and billing section (UX-1): project terms, client billing milestones (deposit and balance),
// extra editor pay and scope quotes, and the cancellation settlement. Each panel is unchanged;
// editor payment records themselves live under Earnings.
export default function ProjectPayPage({ params }: PageProps<"/admin/projects/[id]/pay">) {
  return (
    <Suspense fallback={<SectionLoading />}>
      <PayContent params={params} />
    </Suspense>
  );
}

async function PayContent({ params }: { params: Promise<{ id: string }> }) {
  const id = await workspaceProjectId(params);
  const [detail, access, submissionData, terms, billing, extras] = await Promise.all([
    requireProjectDetail(id),
    getProjectAccessData(id),
    getSubmissionData(id),
    getProjectTerms(id),
    getClientBilling(id),
    getAdminAdjustmentData(id),
  ]);
  const { project: p, internal } = detail;
  const { status, archived, locked } = projectFlags(p);
  const working = workingAssignments(access.assignments);
  const inProgress = working.find((a) => a.status === "in_progress") ?? null;
  const settleable = isSettleable({
    hasSettlement: extras.settlement !== null && extras.settlement !== undefined,
    archived,
    workingCount: working.length,
    status,
    statusBeforeHold: (p.status_before_hold as ProjectStatus | null) ?? null,
  });
  const settlementPreview = settleable
    ? await previewSettlement(id)
    : { preview: null, message: null };

  return (
    <>
      <div id="terms" className="scroll-mt-24">
        <TermsCard projectId={p.id} terms={terms} locked={locked} />
      </div>

      <div id="client-billing" className="scroll-mt-24">
        <ClientBillingPanel
          projectId={p.id}
          milestones={billing.milestones}
          today={billing.today}
          timezone={billing.timezone}
          termsAgreed={terms.some((t) => t.status === "agreed")}
          hasClientPrice={
            internal?.client_price !== null &&
            internal?.client_price !== undefined &&
            internal.client_price > 0
          }
          workStarted={workStarted(status, working)}
          locked={archived}
          cancelled={status === "cancelled"}
        />
      </div>

      <AdminExtraPayPanel
        projectId={p.id}
        assignmentId={inProgress?.id ?? null}
        currency={inProgress?.agreedCurrency ?? p.proposed_currency ?? "LKR"}
        clientCurrency={internal?.client_price_currency ?? "LKR"}
        revisions={submissionData.revisions}
        data={extras}
        today={billing.today}
        locked={locked}
      />

      <CancellationSettlementPanel
        projectId={p.id}
        settlement={extras.settlement}
        preview={settlementPreview.preview}
        previewMessage={settlementPreview.message}
        cancelledAssignmentId={extras.settlement?.assignmentId ?? null}
        cancellationOffers={extras.adjustments.filter((a) => a.kind === "cancellation")}
        archived={archived}
      />

      <Card>
        <CardHeader>
          <CardTitle>Editor payments</CardTitle>
          <CardDescription>
            Editor payment records (milestones, approvals and transfers) are kept under Earnings.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Link
            href="/admin/earnings"
            className={cn(buttonVariants({ variant: "outline" }), "min-h-11 sm:min-h-9")}
          >
            Open earnings
          </Link>
        </CardContent>
      </Card>
    </>
  );
}
