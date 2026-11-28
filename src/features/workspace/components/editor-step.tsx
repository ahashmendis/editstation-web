import { ArrowRight } from "lucide-react";
import Link from "next/link";

import type { StatusTone } from "@/components/status-pill";
import { buttonVariants } from "@/components/ui/button";
import { StatusChip } from "@/components/workspace/status-chip";
import { cn } from "@/lib/utils";

import { STAGE_LABEL, STAGE_TONE, type WorkspaceStage } from "../model";
import { STEP_OWNER_LABEL, type EditorNextStep, type StepOwner } from "../next-step";
import { editorProjectHref } from "../sections";

/** The project's one primary action: opens the section that holds it (never performs it). */
export function EditorNextStepButton({
  projectId,
  step,
  className,
}: {
  projectId: string;
  step: EditorNextStep;
  className?: string;
}) {
  return (
    <Link
      href={editorProjectHref(projectId, step.section)}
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

const OWNER_TONE: Record<StepOwner, StatusTone> = {
  you: "warning",
  studio: "info",
  nobody: "neutral",
};

/** Who moves next, in words ("Your move" / "Waiting on the studio"), never colour alone. */
export function StepOwnerChip({ by }: { by: StepOwner }) {
  return <StatusChip tone={OWNER_TONE[by]}>{STEP_OWNER_LABEL[by]}</StatusChip>;
}

/** The editor-facing stage as an icon and words. */
export function StageChip({ stage }: { stage: WorkspaceStage | null }) {
  if (!stage) return <StatusChip tone="neutral">Status: No offer yet</StatusChip>;
  return <StatusChip tone={STAGE_TONE[stage]}>{`Status: ${STAGE_LABEL[stage]}`}</StatusChip>;
}
