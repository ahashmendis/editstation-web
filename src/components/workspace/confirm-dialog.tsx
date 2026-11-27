"use client";

import { AlertDialog } from "@base-ui/react/alert-dialog";
import { useActionState, useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { FormMessage } from "@/features/authentication/components/form-parts";
import { initialFormState, type FormState } from "@/features/authentication/schemas";

type Action = (prev: FormState, formData: FormData) => Promise<FormState>;
type Variant = "default" | "outline" | "secondary" | "destructive";

/**
 * A consequential server action behind an accessible confirmation dialog (role="alertdialog",
 * focus trapped, Escape and Cancel close it, focus returns to the trigger). The dialog names the
 * action and its consequence; hidden ids are passed as children. The result message is shown
 * next to the trigger after the dialog closes. The server action and the database still decide.
 */
export function ConfirmDialog({
  action,
  triggerLabel,
  title,
  description,
  confirmLabel = "Confirm",
  variant = "default",
  triggerVariant,
  children,
}: {
  action: Action;
  triggerLabel: string;
  title: string;
  description: ReactNode;
  confirmLabel?: string;
  /** Style of the confirm button (destructive for irreversible actions). */
  variant?: Variant;
  /** Style of the trigger button; defaults to the confirm style. */
  triggerVariant?: Variant;
  children?: ReactNode;
}) {
  const [state, formAction, pending] = useActionState(action, initialFormState);
  // Open only for the current result: when the action returns, the dialog closes by itself.
  const [openFor, setOpenFor] = useState<FormState | null>(null);
  const open = openFor === state;

  return (
    <div className="grid gap-3">
      <FormMessage state={state} />
      <AlertDialog.Root open={open} onOpenChange={(next) => setOpenFor(next ? state : null)}>
        <AlertDialog.Trigger
          render={
            <Button
              variant={triggerVariant ?? variant}
              className="min-h-11 justify-self-start sm:min-h-9"
            />
          }
        >
          {triggerLabel}
        </AlertDialog.Trigger>
        <AlertDialog.Portal>
          <AlertDialog.Backdrop className="fixed inset-0 z-50 bg-black/30 transition-opacity duration-150 data-ending-style:opacity-0 data-starting-style:opacity-0 supports-backdrop-filter:backdrop-blur-xs" />
          <AlertDialog.Popup className="bg-popover text-popover-foreground fixed top-1/2 left-1/2 z-50 grid w-[calc(100vw-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 gap-4 rounded-xl border p-5 shadow-lg transition duration-150 data-ending-style:scale-95 data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0 motion-reduce:transition-none">
            <AlertDialog.Title className="text-base font-semibold">{title}</AlertDialog.Title>
            <AlertDialog.Description className="text-muted-foreground text-sm">
              {description}
            </AlertDialog.Description>
            <form action={formAction} className="flex flex-wrap justify-end gap-2">
              {children}
              <AlertDialog.Close
                render={<Button type="button" variant="ghost" className="min-h-11 sm:min-h-9" />}
              >
                Cancel
              </AlertDialog.Close>
              <Button
                type="submit"
                variant={variant}
                disabled={pending}
                className="min-h-11 sm:min-h-9"
              >
                {pending ? "Working…" : confirmLabel}
              </Button>
            </form>
          </AlertDialog.Popup>
        </AlertDialog.Portal>
      </AlertDialog.Root>
    </div>
  );
}
