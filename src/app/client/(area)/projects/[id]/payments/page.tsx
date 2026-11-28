import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { WorkspaceEmptyState } from "@/components/workspace/empty-state";
import { SectionLoading } from "@/components/workspace/section-loading";
import { isPaymentDue } from "@/features/client-area/constants";
import { BankDetailsPanel, MilestoneList } from "@/features/client-area/components/client-ui";
import { clientProjectId, requireClientProject } from "@/features/client-area/project-data";
import { getClientPaymentInfo } from "@/features/client-area/queries";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Payments · Project · Client · EDITSTATION" };

// Payments section (UX-3): this project's payment milestones (amount, due date, status in plain
// words) and the studio's bank details, shown only once the studio has entered them (never
// invented). Client amounts only: never editor pay.
export default function ClientProjectPaymentsPage({
  params,
}: PageProps<"/client/projects/[id]/payments">) {
  return (
    <Suspense fallback={<SectionLoading />}>
      <Payments params={params} />
    </Suspense>
  );
}

async function Payments({
  params,
}: {
  params: PageProps<"/client/projects/[id]/payments">["params"];
}) {
  const id = await clientProjectId(params);
  const [project, info] = await Promise.all([requireClientProject(id), getClientPaymentInfo()]);
  const waiting = project.milestones.some((m) => isPaymentDue(m.payment_status));

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Payments for this project</CardTitle>
          <CardDescription>
            {project.client_status === "cancelled"
              ? "This project was cancelled. The studio will confirm any payment details with you."
              : waiting
                ? "A payment marked Awaiting payment is ready to pay by bank transfer."
                : "What you have paid and what comes next."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {project.milestones.length === 0 ? (
            <WorkspaceEmptyState title="No payments scheduled yet">
              Payments appear here once the studio has agreed the terms with you.
            </WorkspaceEmptyState>
          ) : (
            <MilestoneList milestones={project.milestones} />
          )}
        </CardContent>
      </Card>

      {info.bank_details ? (
        <Card>
          <CardHeader>
            <CardTitle>How to pay</CardTitle>
          </CardHeader>
          <CardContent>
            <BankDetailsPanel details={info.bank_details} />
          </CardContent>
        </Card>
      ) : null}

      <Link
        href="/client/payments"
        className={cn(
          buttonVariants({ variant: "outline" }),
          "min-h-11 w-full sm:min-h-9 sm:w-fit",
        )}
      >
        All my payments
      </Link>
    </>
  );
}
