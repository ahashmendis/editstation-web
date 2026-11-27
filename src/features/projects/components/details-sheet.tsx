"use client";

import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";

/** Opens the existing project details form in a side panel (UX-1); the form itself is unchanged. */
export function DetailsSheet({ children }: { children: ReactNode }) {
  return (
    <Sheet>
      <SheetTrigger render={<Button variant="outline" className="min-h-11 sm:min-h-9" />}>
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
