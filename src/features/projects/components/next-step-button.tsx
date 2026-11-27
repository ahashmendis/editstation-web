import { ArrowRight } from "lucide-react";
import Link from "next/link";

import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import type { NextStep } from "../next-step";
import { projectSectionHref } from "../sections";

/** The project's one primary action: opens the section that holds it. */
export function NextStepButton({
  projectId,
  step,
  className,
}: {
  projectId: string;
  step: NextStep;
  className?: string;
}) {
  return (
    <Link
      href={projectSectionHref(projectId, step.section)}
      className={cn(
        buttonVariants({ variant: "default", size: "lg" }),
        "min-h-11 px-4 text-base",
        className,
      )}
    >
      {step.label}
      <ArrowRight aria-hidden data-icon="inline-end" />
    </Link>
  );
}
