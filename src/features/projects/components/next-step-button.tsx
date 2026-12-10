"use client";

import { ArrowRight } from "lucide-react";
import Link from "next/link";

import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import type { NextStep } from "../next-step";
import { nextStepHref } from "../sections";
import { OPEN_DETAILS_EVENT } from "./details-sheet";

/** The project's one primary action: opens the section (and card) that holds it. */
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
      href={nextStepHref(projectId, step)}
      // Already on that page: a link to the same address does not remount anything, so tell the
      // details panel directly.
      onClick={() => {
        if (step.anchor === "edit-details") window.dispatchEvent(new Event(OPEN_DETAILS_EVENT));
      }}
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
