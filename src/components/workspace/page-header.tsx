import { ArrowLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type Crumb = { label: string; href?: string };

/**
 * The top of a workspace screen: breadcrumbs, a Back button, the title with status chips, one
 * primary action and (optionally) the section navigation underneath. Server-rendered.
 */
export function PageHeader({
  title,
  subtitle,
  breadcrumbs = [],
  back,
  chips,
  primaryAction,
  secondaryActions,
  children,
}: {
  title: string;
  subtitle?: ReactNode;
  breadcrumbs?: Crumb[];
  /** Where Back goes (a real link, so it works without JavaScript and in a new tab). */
  back?: { href: string; label: string };
  chips?: ReactNode;
  /** The one large primary action of the screen. */
  primaryAction?: ReactNode;
  secondaryActions?: ReactNode;
  /** Rendered under the title row, e.g. a SectionNav. */
  children?: ReactNode;
}) {
  return (
    <header className="grid min-w-0 gap-4">
      {back || breadcrumbs.length > 0 ? (
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
          {back ? (
            <Link
              href={back.href}
              className={cn(buttonVariants({ variant: "outline" }), "min-h-11 sm:min-h-9")}
            >
              <ArrowLeft aria-hidden />
              {back.label}
            </Link>
          ) : null}
          {breadcrumbs.length > 0 ? (
            <nav aria-label="Breadcrumb" className="min-w-0">
              <ol className="text-muted-foreground flex min-w-0 flex-wrap items-center gap-1 text-sm">
                {breadcrumbs.map((c, i) => {
                  const last = i === breadcrumbs.length - 1;
                  return (
                    <li key={`${c.label}-${i}`} className="flex min-w-0 items-center gap-1">
                      {c.href && !last ? (
                        <Link
                          href={c.href}
                          className="hover:text-foreground focus-visible:ring-ring rounded-sm underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:outline-none"
                        >
                          {c.label}
                        </Link>
                      ) : (
                        <span
                          aria-current={last ? "page" : undefined}
                          className={cn("truncate", last && "text-foreground")}
                        >
                          {c.label}
                        </span>
                      )}
                      {last ? null : <ChevronRight aria-hidden className="size-3.5 shrink-0" />}
                    </li>
                  );
                })}
              </ol>
            </nav>
          ) : null}
        </div>
      ) : null}

      <div className="flex min-w-0 flex-wrap items-start justify-between gap-4">
        <div className="grid min-w-0 gap-2">
          <h1 className="text-2xl font-semibold tracking-tight break-words">{title}</h1>
          {subtitle ? <div className="text-muted-foreground text-sm">{subtitle}</div> : null}
          {chips ? <div className="flex flex-wrap items-center gap-2">{chips}</div> : null}
        </div>
        {primaryAction || secondaryActions ? (
          <div className="flex w-full flex-wrap items-start gap-2 sm:w-auto sm:justify-end">
            {secondaryActions}
            {primaryAction}
          </div>
        ) : null}
      </div>
      {children}
    </header>
  );
}
