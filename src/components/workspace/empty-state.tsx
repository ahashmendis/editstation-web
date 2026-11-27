import { Inbox } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * An empty list or section in the workspace: what is missing and the one thing to do about it.
 * The action is a real button (a link styled as one, or any element passed in `action`).
 */
export function WorkspaceEmptyState({
  title,
  children,
  action,
  icon,
}: {
  title: string;
  children?: ReactNode;
  action?: { href: string; label: string } | ReactNode;
  icon?: ReactNode;
}) {
  const isLink =
    typeof action === "object" && action !== null && "href" in action && "label" in action;
  return (
    <div className="grid justify-items-start gap-2 rounded-xl border border-dashed p-6">
      <span aria-hidden className="text-muted-foreground [&_svg]:size-6">
        {icon ?? <Inbox />}
      </span>
      <p className="font-medium">{title}</p>
      {children ? <p className="text-muted-foreground max-w-prose text-sm">{children}</p> : null}
      {action ? (
        <div className="pt-1">
          {isLink ? (
            <Link
              href={(action as { href: string }).href}
              className={cn(buttonVariants({ variant: "outline" }), "min-h-11 sm:min-h-9")}
            >
              {(action as { label: string }).label}
            </Link>
          ) : (
            (action as ReactNode)
          )}
        </div>
      ) : null}
    </div>
  );
}
