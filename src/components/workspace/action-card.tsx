import Link from "next/link";
import type { ReactNode } from "react";

import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { StatusChip } from "./status-chip";

/**
 * A queue item on a dashboard: a count, what it counts, and one button that opens the filtered
 * list. A card with work waiting is emphasised (left edge, primary button, "Needs action" chip); a
 * zero card stays visible but is de-emphasised (dashed, muted count, outline button, "Nothing
 * waiting" in words), so the difference never relies on colour alone.
 */
export function ActionCard({
  count,
  display,
  label,
  hint,
  href,
  actionLabel,
  icon,
  owner = "you",
}: {
  count: number;
  /** How to show the count (e.g. "100+" for a capped list); defaults to the number. */
  display?: string;
  label: string;
  hint?: string;
  href: string;
  actionLabel: string;
  icon?: ReactNode;
  /**
   * Who moves next on these items. "you" (default) is the emphasised "Needs action" card;
   * "studio" items are only followed by the viewer: a plain edge, a "Waiting on the studio" chip
   * and an outline button.
   */
  owner?: "you" | "studio";
}) {
  const waiting = count > 0;
  const mine = owner === "you";
  const shown = display ?? String(count);
  const id = `action-card-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  return (
    <section
      aria-labelledby={id}
      className={cn(
        "flex min-w-0 flex-col gap-3 rounded-xl border p-4",
        waiting
          ? cn(
              "bg-card text-card-foreground border-l-4",
              mine ? "border-l-primary" : "border-l-border",
            )
          : "bg-muted/30 text-muted-foreground border-dashed",
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="grid min-w-0 gap-1">
          <p
            className={cn(
              "font-semibold tabular-nums",
              waiting ? "text-foreground text-3xl" : "text-2xl",
            )}
            aria-hidden
          >
            {shown}
          </p>
          <h3 id={id} className={cn("text-sm font-medium", waiting && "text-foreground")}>
            <span className="sr-only">{shown} </span>
            {label}
          </h3>
          {waiting ? (
            <div className="flex flex-wrap items-center gap-2">
              {mine ? (
                <StatusChip tone="warning">Needs action</StatusChip>
              ) : (
                <StatusChip tone="info">Waiting on the studio</StatusChip>
              )}
              {hint ? <span className="text-muted-foreground text-xs">{hint}</span> : null}
            </div>
          ) : (
            <p className="text-xs">Nothing waiting</p>
          )}
        </div>
        {icon ? (
          <span aria-hidden className="text-muted-foreground [&_svg]:size-5">
            {icon}
          </span>
        ) : null}
      </div>
      <Link
        href={href}
        className={cn(
          buttonVariants({ variant: waiting ? (mine ? "default" : "outline") : "ghost" }),
          "mt-auto min-h-11 w-full sm:min-h-9",
          !waiting && "border-border border",
        )}
      >
        {actionLabel}
      </Link>
    </section>
  );
}

/** A plain figure (count or value) with its label; for context, not for action. */
export function StatTile({
  value,
  label,
  href,
  actionLabel,
}: {
  value: ReactNode;
  label: string;
  href?: string;
  actionLabel?: string;
}) {
  return (
    <div className="bg-card text-card-foreground grid min-w-0 content-start gap-1 rounded-xl border p-4">
      <p className="text-2xl font-semibold tabular-nums">{value}</p>
      <p className="text-muted-foreground text-sm">{label}</p>
      {href && actionLabel ? (
        <Link
          href={href}
          className={cn(buttonVariants({ variant: "outline", size: "sm" }), "mt-2 w-fit")}
        >
          {actionLabel}
        </Link>
      ) : null}
    </div>
  );
}
