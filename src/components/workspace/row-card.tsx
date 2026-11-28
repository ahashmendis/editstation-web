import { ArrowRight } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * One list row as one whole-row target: the full card is a single link (44px+, hover and focus on
 * the whole card) to the row's page, ending in a button-styled label that says what opening it
 * does ("Open project"). Nothing interactive may sit inside it; rows with their own forms keep a
 * separate button instead. Server-rendered.
 */
export function RowCard({
  href,
  title,
  meta,
  chips,
  children,
  actionLabel,
}: {
  href: string;
  title: string;
  /** A short secondary line under the title (reference, type). */
  meta?: ReactNode;
  chips?: ReactNode;
  children?: ReactNode;
  /** The words on the button-styled end of the row. */
  actionLabel: string;
}) {
  return (
    <Link
      href={href}
      className="bg-card text-card-foreground hover:bg-muted/50 focus-visible:ring-ring group grid min-h-11 min-w-0 gap-3 rounded-xl border p-4 transition-colors focus-visible:ring-2 focus-visible:outline-none"
    >
      <div className="flex min-w-0 items-start justify-between gap-2">
        <div className="grid min-w-0 flex-1 gap-0.5">
          <span className="font-medium break-words underline-offset-4 group-hover:underline">
            {title}
          </span>
          {meta ? <span className="text-muted-foreground text-xs break-words">{meta}</span> : null}
        </div>
        <ArrowRight
          aria-hidden
          className="text-muted-foreground mt-1 size-4 shrink-0 transition-transform group-hover:translate-x-0.5"
        />
      </div>
      {chips ? <div className="flex flex-wrap items-center gap-2">{chips}</div> : null}
      {children ? <div className="grid min-w-0 gap-2 text-sm">{children}</div> : null}
      <span
        className={cn(
          buttonVariants({ variant: "outline" }),
          "group-hover:bg-muted pointer-events-none min-h-11 w-full sm:min-h-9 sm:w-fit",
        )}
      >
        {actionLabel}
      </span>
    </Link>
  );
}
