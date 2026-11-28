import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { EmptyState } from "@/components/empty-state";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { SectionLoading } from "@/components/workspace/section-loading";
import { EditorAdjustmentOffers } from "@/features/adjustments/components/panels";
import { EditorPaymentList } from "@/features/payments/components/editor-payment-list";
import { listMyPayments, type EditorPaymentRow } from "@/features/payments/queries";
import { EditorTermsSummary } from "@/features/projects/components/editor-terms";
import { getEditorTerms } from "@/features/projects/queries";
import { editorProjectId, loadEditorWork } from "@/features/workspace/project-data";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Pay · Project · Editor · EDITSTATION" };

// Pay section (UX-2): the editor's OWN pay on this project, from the existing sources of truth:
// the editor-safe terms summary (editor_get_terms), extra pay offers (editor_list_adjustments,
// accept or decline here) and the editor's own pay milestones (editor_list_payments). Never client
// prices, client billing or hold reasons.
export default function EditorProjectPayPage({ params }: PageProps<"/editor/projects/[id]/pay">) {
  return (
    <Suspense fallback={<SectionLoading />}>
      <PayContent params={params} />
    </Suspense>
  );
}

async function PayContent({ params }: { params: Promise<{ id: string }> }) {
  const id = await editorProjectId(params);
  // The project first: no access is a 404 before anything else is read.
  const { offers } = await loadEditorWork(id);
  const [terms, payments] = await Promise.all([
    getEditorTerms(id),
    listMyPayments()
      .then((rows) => rows.filter((r) => r.projectId === id))
      .catch((): EditorPaymentRow[] | null => null),
  ]);

  return (
    <>
      <EditorAdjustmentOffers offers={offers} />
      <EditorTermsSummary terms={terms} />
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <CardTitle>Your pay milestones</CardTitle>
            <Link
              href="/editor/earnings"
              className={cn(buttonVariants({ variant: "outline" }), "min-h-11 sm:min-h-9")}
            >
              All earnings
            </Link>
          </div>
          <CardDescription>
            What Lenscape has committed to pay you on this project and what has been paid.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {payments === null ? (
            <p role="alert" className="text-sm">
              Your pay could not be loaded. Reload the page to try again.
            </p>
          ) : payments.length === 0 ? (
            <EmptyState title="No pay milestones yet">
              Pay appears here once the studio confirms you on this project.
            </EmptyState>
          ) : (
            <EditorPaymentList rows={payments} />
          )}
        </CardContent>
      </Card>
    </>
  );
}
