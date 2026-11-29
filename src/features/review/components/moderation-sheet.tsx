"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useActionState, useState, useTransition, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { NOTICE_PARAM, withNotice, type NoticeKey } from "@/components/workspace/notices";
import { AreaField } from "@/features/access/components/stay-form";
import { FormMessage } from "@/features/authentication/components/form-parts";
import { initialFormState, type FormState } from "@/features/authentication/schemas";

import { moderateReviewCommentAction } from "../admin-actions";
import { availableActions, type CommentStatus, type ModerationAction } from "../moderation";
import { INSTRUCTION_MAX, NOTE_MAX } from "../schemas";
import { formatTimecode } from "../timecode";

const NOTICE: Record<ModerationAction, NoticeKey> = {
  approve: "comment-approved",
  reject: "comment-rejected",
  reopen: "comment-reopened",
  resolve: "comment-resolved",
  note: "comment-note-saved",
};

export type ModerationComment = {
  id: string;
  version: number;
  positionMs: number;
  body: string;
  status: CommentStatus;
  editorInstruction: string | null;
  internalNote: string | null;
  attached: boolean;
};

/**
 * Moderation of one review comment in a side panel (Phase 3a): approve with an editable
 * instruction, reject with an internal reason, reopen, resolve, or save an internal note. Only the
 * actions the comment's state allows are shown; the database enforces them again. On success the
 * panel closes and the page shows the result in the ActionBanner (a fixed notice key in the URL);
 * errors stay in the panel with the typed text kept.
 */
export function ModerationSheet({
  projectId,
  comment,
}: {
  projectId: string;
  comment: ModerationComment;
}) {
  const [open, setOpen] = useState(false);
  // One action at a time: while one form is sending, every submit button in the sheet is disabled.
  const [busy, setBusy] = useState<ModerationAction | null>(null);
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const actions = availableActions(comment.status, comment.attached);
  const p = `moderate-${comment.id}`;

  const onDone = (action: ModerationAction) => {
    setOpen(false);
    const next = new URLSearchParams(params.toString());
    next.delete(NOTICE_PARAM);
    const query = next.toString();
    router.replace(withNotice(query ? `${pathname}?${query}` : pathname, NOTICE[action]), {
      scroll: false,
    });
  };

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger
        aria-label={`Moderate the comment at ${formatTimecode(comment.positionMs)}`}
        render={<Button variant="outline" className="min-h-11 w-full sm:min-h-9 sm:w-fit" />}
      >
        Moderate
      </SheetTrigger>
      <SheetContent className="overflow-y-auto data-[side=right]:w-full data-[side=right]:sm:max-w-xl">
        <SheetHeader className="pr-12">
          <SheetTitle>Moderate comment</SheetTitle>
          <SheetDescription>
            Version {comment.version} at {formatTimecode(comment.positionMs)}. The editor never sees
            the reviewer&apos;s words or name, only the instruction you approve, and only once it is
            sent with a change request.
          </SheetDescription>
        </SheetHeader>
        <div className="grid gap-6 px-4 pb-8">
          <section className="grid gap-1" aria-label="Original comment">
            <h3 className="text-sm font-medium">Original comment (never shown to the editor)</h3>
            <p className="bg-muted rounded-md p-3 text-sm break-words whitespace-pre-wrap">
              {comment.body}
            </p>
          </section>

          {actions.includes("approve") ? (
            <ModerationForm
              projectId={projectId}
              commentId={comment.id}
              action="approve"
              submitLabel={comment.attached ? "Approve again" : "Approve for editor"}
              onDone={onDone}
              busy={busy}
              onBusy={setBusy}
            >
              {(state) => (
                <>
                  {comment.attached ? (
                    <div className="grid gap-1">
                      <p className="text-sm font-medium">Instruction for the editor</p>
                      <p className="text-sm break-words whitespace-pre-wrap">
                        {comment.editorInstruction}
                      </p>
                      <p className="text-muted-foreground text-sm">
                        Already sent with a change request: the instruction stays as the editor saw
                        it.
                      </p>
                    </div>
                  ) : (
                    <AreaField
                      id={`${p}-instruction`}
                      name="editorInstruction"
                      label="Instruction for the editor"
                      hint="What the editor should change. Leave it as the reviewer wrote it, or rewrite it. Never include client names, prices or contact details."
                      rows={4}
                      maxLength={INSTRUCTION_MAX}
                      defaultValue={comment.editorInstruction ?? comment.body}
                      state={state}
                    />
                  )}
                  <NoteField id={`${p}-approve-note`} state={state} comment={comment} />
                </>
              )}
            </ModerationForm>
          ) : null}

          {actions.includes("resolve") ? (
            <ModerationForm
              projectId={projectId}
              commentId={comment.id}
              action="resolve"
              submitLabel="Mark resolved"
              onDone={onDone}
              busy={busy}
              onBusy={setBusy}
            >
              <p className="text-muted-foreground text-sm">
                Resolve it when the editor has dealt with it. Nothing is resolved automatically.
              </p>
            </ModerationForm>
          ) : null}

          {actions.includes("reopen") ? (
            <ModerationForm
              projectId={projectId}
              commentId={comment.id}
              action="reopen"
              submitLabel="Reopen"
              variant="outline"
              onDone={onDone}
              busy={busy}
              onBusy={setBusy}
            >
              <p className="text-muted-foreground text-sm">
                Reopen to moderate it again. A reopened comment is hidden from the editor until you
                approve it again.
              </p>
            </ModerationForm>
          ) : null}

          {actions.includes("reject") ? (
            <ModerationForm
              projectId={projectId}
              commentId={comment.id}
              action="reject"
              submitLabel="Reject"
              variant="destructive"
              onDone={onDone}
              busy={busy}
              onBusy={setBusy}
            >
              {(state) => (
                <AreaField
                  id={`${p}-reject-note`}
                  name="internalNote"
                  label="Reason for rejecting (internal)"
                  hint="Only admins see this. A rejected comment never reaches the editor."
                  maxLength={NOTE_MAX}
                  defaultValue={comment.internalNote ?? ""}
                  ariaRequired
                  state={state}
                />
              )}
            </ModerationForm>
          ) : null}

          {actions.includes("note") && !actions.includes("approve") ? (
            <ModerationForm
              projectId={projectId}
              commentId={comment.id}
              action="note"
              submitLabel="Save note"
              variant="outline"
              onDone={onDone}
              busy={busy}
              onBusy={setBusy}
            >
              {(state) => <NoteField id={`${p}-note`} state={state} comment={comment} />}
            </ModerationForm>
          ) : null}
        </div>
      </SheetContent>
    </Sheet>
  );
}

function NoteField({
  id,
  state,
  comment,
}: {
  id: string;
  state: FormState;
  comment: ModerationComment;
}) {
  return (
    <AreaField
      id={id}
      name="internalNote"
      label="Internal note (optional)"
      hint="Only admins see this. Clear the text to remove the note."
      rows={2}
      maxLength={NOTE_MAX}
      defaultValue={comment.internalNote ?? ""}
      state={state}
    />
  );
}

function ModerationForm({
  projectId,
  commentId,
  action,
  submitLabel,
  variant = "default",
  onDone,
  busy,
  onBusy,
  children,
}: {
  projectId: string;
  commentId: string;
  action: ModerationAction;
  submitLabel: string;
  variant?: "default" | "outline" | "destructive";
  onDone: (action: ModerationAction) => void;
  busy: ModerationAction | null;
  onBusy: (action: ModerationAction | null) => void;
  children?: ReactNode | ((state: FormState) => ReactNode);
}) {
  const [state, formAction, pending] = useActionState(
    async (prev: FormState, formData: FormData) => {
      onBusy(action);
      try {
        const result = await moderateReviewCommentAction(prev, formData);
        if (result.status === "success") onDone(action);
        return result;
      } finally {
        onBusy(null);
      }
    },
    initialFormState,
  );
  const [, startTransition] = useTransition();
  // Success closes the panel; only errors are shown here.
  const shown = state.status === "error" ? state : initialFormState;

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (busy !== null) return;
        const formData = new FormData(event.currentTarget);
        startTransition(() => formAction(formData));
      }}
      className="grid gap-3 border-t pt-4"
      noValidate
    >
      <FormMessage state={shown} />
      <input type="hidden" name="projectId" value={projectId} />
      <input type="hidden" name="commentId" value={commentId} />
      <input type="hidden" name="action" value={action} />
      {typeof children === "function" ? children(shown) : children}
      <Button
        type="submit"
        variant={variant}
        className="justify-self-start"
        disabled={pending || busy !== null}
      >
        {pending ? "Working\u2026" : submitLabel}
      </Button>
    </form>
  );
}
