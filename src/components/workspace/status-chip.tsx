import { Circle, CircleCheck, CircleX, Clock, TriangleAlert, type LucideIcon } from "lucide-react";

import type { StatusTone } from "@/components/status-pill";
import { cn } from "@/lib/utils";

const ICON: Record<StatusTone, LucideIcon> = {
  success: CircleCheck,
  warning: TriangleAlert,
  info: Clock,
  danger: CircleX,
  neutral: Circle,
};

const ICON_COLOUR: Record<StatusTone, string> = {
  success: "text-success",
  warning: "text-warning",
  info: "text-brand-text",
  danger: "text-destructive",
  neutral: "text-muted-foreground",
};

/**
 * A status as an icon plus words (design system: status is never colour alone). The text stays in
 * the normal text colour; only the icon carries the tone, and its shape differs per tone too.
 */
export function StatusChip({
  tone,
  children,
  className,
}: {
  tone: StatusTone;
  children: string;
  className?: string;
}) {
  const Icon = ICON[tone];
  return (
    <span
      className={cn(
        "bg-secondary text-secondary-foreground inline-flex min-h-6 w-fit shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium",
        className,
      )}
    >
      <Icon aria-hidden className={cn("size-3.5 shrink-0", ICON_COLOUR[tone])} />
      {children}
    </span>
  );
}
