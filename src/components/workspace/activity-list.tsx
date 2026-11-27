import { ChevronRight } from "lucide-react";
import Link from "next/link";

import { cn } from "@/lib/utils";

export type ActivityItem = {
  id: string;
  /** The audit text ("Terms agreed"). */
  label: string;
  /** Secondary words, e.g. the record type or where the row leads ("Pay and billing"). */
  meta?: string;
  /** Formatted time. */
  time: string;
  /** Where the row leads; rows without a page are plain text. */
  href?: string | null;
};

/**
 * A short activity list where each row is one whole-row button-style target (44px tall, hover and
 * focus on the full row) leading to the right page; the audit text stays as written.
 */
export function ActivityList({ items, label }: { items: ActivityItem[]; label: string }) {
  return (
    <ul aria-label={label} className="-mx-2 grid gap-1 text-sm">
      {items.map((item) => {
        const body = (
          <>
            <span className="grid min-w-0 flex-1 gap-0.5">
              <span className="font-medium break-words">{item.label}</span>
              {item.meta ? (
                <span className="text-muted-foreground text-xs break-words">{item.meta}</span>
              ) : null}
            </span>
            <span className="text-muted-foreground shrink-0 text-xs tabular-nums">{item.time}</span>
            {item.href ? (
              <ChevronRight aria-hidden className="text-muted-foreground size-4 shrink-0" />
            ) : (
              <span aria-hidden className="size-4 shrink-0" />
            )}
          </>
        );
        const row = "flex min-h-11 min-w-0 items-center gap-3 rounded-lg px-2 py-2";
        return (
          <li key={item.id}>
            {item.href ? (
              <Link
                href={item.href}
                className={cn(
                  row,
                  "hover:bg-muted focus-visible:ring-ring hover:border-border border border-transparent transition-colors focus-visible:ring-2 focus-visible:outline-none",
                )}
              >
                {body}
              </Link>
            ) : (
              <div className={row}>{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
