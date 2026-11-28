import Link from "next/link";

import { StatusPill } from "@/components/status-pill";
import { buttonVariants } from "@/components/ui/button";
import { StatusChip } from "@/components/workspace/status-chip";
import { cn } from "@/lib/utils";

import {
  clientStatus,
  formatAmount,
  formatDay,
  milestoneKindLabel,
  paymentStatus,
  requestStatus,
} from "../constants";
import { STEP_OWNER_LABEL, type ClientNextStep, type ClientStepOwner } from "../next-step";
import type { ClientMilestone } from "../schemas";

/** Client-facing project status: words plus a dot (never colour alone). */
export function ClientStatusPill({ status }: { status: string }) {
  const s = clientStatus(status);
  return <StatusPill tone={s.tone}>{s.label}</StatusPill>;
}

/** Client-facing project status as a workspace chip (icon shape plus words). */
export function ClientStatusChip({ status }: { status: string }) {
  const s = clientStatus(status);
  return <StatusChip tone={s.tone}>{s.label}</StatusChip>;
}

/** Client-facing status of a project request, as a workspace chip. */
export function RequestStatusChip({ status }: { status: string }) {
  const s = requestStatus(status);
  return <StatusChip tone={s.tone}>{s.label}</StatusChip>;
}

/** Who moves next on a project ("Your move" / "Waiting on the studio" / "Nothing to do"). */
export function ClientStepChip({ by }: { by: ClientStepOwner }) {
  const tone = by === "you" ? "warning" : by === "studio" ? "info" : "neutral";
  return <StatusChip tone={tone}>{STEP_OWNER_LABEL[by]}</StatusChip>;
}

/**
 * The client's one next-step button (it only navigates). Primary when the client has something to
 * do; outline for "Start another project". Nothing when the studio moves next.
 */
export function ClientNextStepButton({
  step,
  className,
}: {
  step: ClientNextStep;
  className?: string;
}) {
  if (!step.action) return null;
  return (
    <Link
      href={step.action.href}
      className={cn(
        buttonVariants({ variant: step.by === "you" ? "default" : "outline" }),
        "min-h-11 sm:min-h-9",
        className,
      )}
    >
      {step.action.label}
    </Link>
  );
}

export function PaymentStatusPill({ status }: { status: string }) {
  const s = paymentStatus(status);
  return <StatusPill tone={s.tone}>{s.label}</StatusPill>;
}

/** One project's payment milestones (deposit, balance...) with their status. */
export function MilestoneList({ milestones }: { milestones: ClientMilestone[] }) {
  return (
    <ul className="divide-y">
      {milestones.map((m) => {
        const due = formatDay(m.due_date);
        const received = formatDay(m.received_at);
        return (
          <li key={m.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
            <div className="grid min-w-0 gap-0.5">
              <p className="text-sm font-medium">
                {milestoneKindLabel(m.kind)}:{" "}
                <span className="tabular-nums">{formatAmount(m.amount, m.currency)}</span>
              </p>
              <p className="text-muted-foreground text-xs">
                {received
                  ? `Received ${received}`
                  : due
                    ? `Due ${due}`
                    : m.invoice_issued_at
                      ? "Invoiced"
                      : "The studio will invoice this later"}
              </p>
            </div>
            <PaymentStatusPill status={m.payment_status} />
          </li>
        );
      })}
    </ul>
  );
}

/** Studio bank transfer details, shown only when the admin has set them. */
export function BankDetailsPanel({ details }: { details: string }) {
  return (
    <div className="grid gap-2">
      <p className="text-sm">Bank transfer details provided by the studio:</p>
      <pre className="bg-muted rounded-md p-3 font-sans text-sm break-words whitespace-pre-wrap">
        {details}
      </pre>
    </div>
  );
}
