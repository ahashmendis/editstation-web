"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { isCurrentSection, type SectionNavItem } from "./section-path";

export type { SectionNavItem };

/**
 * Route-based tabs: each section is its own URL (Back, bookmarks and shared links work). Rendered
 * as buttons; the current one carries aria-current="page". On a phone the row scrolls sideways
 * inside itself, so the page never scrolls horizontally.
 */
export function SectionNav({ label, items }: { label: string; items: SectionNavItem[] }) {
  const pathname = usePathname();
  const listRef = useRef<HTMLUListElement>(null);
  const currentRef = useRef<HTMLAnchorElement>(null);

  // Keep the current tab visible on narrow screens after navigating, by scrolling only the tab
  // row itself (never the page, so nothing jumps vertically).
  useEffect(() => {
    const list = listRef.current;
    const tab = currentRef.current;
    if (!list || !tab) return;
    // The list is positioned, so offsetLeft is measured from its own left edge.
    const left = tab.offsetLeft;
    const right = left + tab.offsetWidth;
    if (left < list.scrollLeft) list.scrollLeft = Math.max(0, left - 16);
    else if (right > list.scrollLeft + list.clientWidth)
      list.scrollLeft = right - list.clientWidth + 16;
  }, [pathname]);

  return (
    <nav aria-label={label} className="-mx-4 min-w-0 sm:mx-0">
      <ul
        ref={listRef}
        className="relative flex min-w-0 snap-x gap-1 overflow-x-auto border-b px-4 pb-2 sm:px-0"
      >
        {items.map((item) => {
          const current = isCurrentSection(pathname, item);
          return (
            <li key={item.href} className="shrink-0 snap-start">
              <Link
                ref={current ? currentRef : undefined}
                href={item.href}
                scroll={false}
                aria-current={current ? "page" : undefined}
                className={cn(
                  buttonVariants({ variant: current ? "secondary" : "ghost" }),
                  "min-h-11 px-3 sm:min-h-9",
                  current ? "border-border text-foreground font-semibold" : "text-muted-foreground",
                )}
              >
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
