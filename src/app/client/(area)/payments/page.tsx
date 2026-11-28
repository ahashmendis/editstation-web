import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { Loading } from "@/components/auth-shell";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ActivityList } from "@/components/workspace/activity-list";
import { WorkspaceEmptyState } from "@/components/workspace/empty-state";
import { PageHeader } from "@/components/workspace/page-header";
import { BankDetailsPanel, MilestoneList } from "@/features/client-area/components/client-ui";
import {
  cancelledProjectIds,
  paymentsToMake,
  paymentToMakeItem,
} from "@/features/client-area/dashboard";
import { getClientPaymentInfo, listClientProjects } from "@/features/client-area/queries";
import { clientProjectHref } from "@/features/client-area/sections";
import { requireClient } from "@/lib/auth/access";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Payments · Client · EDITSTATION" };

export default function ClientPaymentsPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Payments />
    </Suspense>
  );
}

async function Payments() {
  await requireClient();
  const [info, projects] = await Promise.all([getClientPaymentInfo(), listClientProjects()]);
  const withPayments = info.projects.filter((p) => p.milestones.length > 0);
  const toPay = paymentsToMake(info, cancelledProjectIds(projects));

  return (
    <main className="mx-auto grid w-full max-w-4xl min-w-0 gap-8 px-4 py-10">
      <PageHeader
        title="Payments"
        subtitle="What you have paid and what is due, by project."
        breadcrumbs={[{ label: "Overview", href: "/client" }, { label: "Payments" }]}
      />

      {/* The dashboard's "Payments to make" count equals these rows. */}
      <section aria-labelledby="to-pay" className="grid gap-3">
        <h2 id="to-pay" className="text-lg font-semibold">
          To pay ({toPay.length})
        </h2>
        {toPay.length === 0 ? (
          <p className="text-muted-foreground text-sm">Nothing to pay right now.</p>
        ) : (
          <ActivityList label="Payments to make" items={toPay.map(paymentToMakeItem)} />
        )}
      </section>

      {/* Shown only once the studio has entered its bank details (never invented). */}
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

      <section aria-labelledby="by-project" className="grid gap-3">
        <h2 id="by-project" className="text-lg font-semibold">
          By project
        </h2>
        {withPayments.length === 0 ? (
          <WorkspaceEmptyState title="No payments yet">
            Payments appear here once the studio has agreed the terms of a project with you.
          </WorkspaceEmptyState>
        ) : (
          withPayments.map((p) => (
            <Card key={p.project_id}>
              <CardHeader>
                <CardTitle className="break-words">{p.title}</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-3">
                <MilestoneList milestones={p.milestones} />
                <Link
                  href={clientProjectHref(p.project_id, "payments")}
                  className={cn(
                    buttonVariants({ variant: "outline" }),
                    "min-h-11 w-full sm:min-h-9 sm:w-fit",
                  )}
                >
                  <span className="sr-only">{p.title}: </span>Open project payments
                </Link>
              </CardContent>
            </Card>
          ))
        )}
      </section>
    </main>
  );
}
