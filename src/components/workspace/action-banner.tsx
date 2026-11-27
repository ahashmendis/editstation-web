"use client";

import { CircleCheck, Info, X } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";

import { Button } from "@/components/ui/button";

import { NOTICE_PARAM, parseNotice } from "./notices";

/**
 * The result of an action that redirected (e.g. "Project created"), so the message survives the
 * redirect. The URL carries only a key from a fixed list (see notices.ts); unknown keys show
 * nothing. Announced politely to screen readers and dismissible; dismissing also removes the key
 * from the URL so a reload or a shared link does not repeat it.
 */
export function ActionBanner() {
  return (
    <Suspense fallback={null}>
      <Banner />
    </Suspense>
  );
}

function Banner() {
  const params = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const notice = parseNotice(params.get(NOTICE_PARAM));
  const [dismissed, setDismissed] = useState<string | null>(null);

  return (
    <div role="status" aria-live="polite" className="empty:hidden">
      {notice && dismissed !== notice.key ? (
        <div className="bg-card flex items-start gap-3 rounded-xl border p-4 text-sm">
          {notice.tone === "success" ? (
            <CircleCheck aria-hidden className="text-success mt-0.5 size-4 shrink-0" />
          ) : (
            <Info aria-hidden className="text-brand-text mt-0.5 size-4 shrink-0" />
          )}
          <p className="min-w-0 flex-1">
            <span className="sr-only">{notice.tone === "success" ? "Done: " : "Note: "}</span>
            {notice.message}
          </p>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="-my-1 size-9 shrink-0"
            aria-label="Dismiss message"
            onClick={() => {
              setDismissed(notice.key);
              const next = new URLSearchParams(params.toString());
              next.delete(NOTICE_PARAM);
              const query = next.toString();
              router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
            }}
          >
            <X aria-hidden />
          </Button>
        </div>
      ) : null}
    </div>
  );
}
