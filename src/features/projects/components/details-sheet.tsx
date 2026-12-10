"use client";

import { useEffect, useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";

/** Sent by the next-step button when it points at this panel from the same page. */
export const OPEN_DETAILS_EVENT = "editstation:open-details";
const DETAILS_HASH = "#edit-details";

/**
 * Opens the existing project details form in a side panel (UX-1); the form itself is unchanged.
 * It also opens when the page is reached with #edit-details (the next-step button), or when that
 * button is pressed while already on this page.
 */
export function DetailsSheet({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    // Opening from an address or an event is syncing with something outside React.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (window.location.hash === DETAILS_HASH) setOpen(true);
    const show = () => setOpen(true);
    window.addEventListener(OPEN_DETAILS_EVENT, show);
    return () => window.removeEventListener(OPEN_DETAILS_EVENT, show);
  }, []);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger
        id="edit-details"
        render={<Button variant="outline" className="min-h-11 sm:min-h-9" />}
      >
        Edit details
      </SheetTrigger>
      <SheetContent className="overflow-y-auto data-[side=right]:w-full data-[side=right]:sm:max-w-xl">
        <SheetHeader className="pr-12">
          <SheetTitle>Edit details</SheetTitle>
          <SheetDescription>Saving details never creates a new brief version.</SheetDescription>
        </SheetHeader>
        <div className="px-4 pb-8">{children}</div>
      </SheetContent>
    </Sheet>
  );
}
