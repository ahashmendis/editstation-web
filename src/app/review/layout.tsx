import type { Metadata } from "next";

import { Wordmark } from "@/components/wordmark";
import { NO_INDEX } from "@/lib/seo/site";

// Client review pages (/review/<token>): a reviewer with a link and no account. Only the brand
// wordmark, deliberately not a link: nothing here leads into the site's other areas. Never indexed
// (also X-Robots-Tag in next.config.ts and a robots.txt rule).
export const metadata: Metadata = { title: "Video review · EDITSTATION", robots: NO_INDEX };

export default function ReviewLayout({ children }: LayoutProps<"/review">) {
  return (
    <div className="flex flex-1 flex-col">
      <header className="border-b">
        <div className="mx-auto flex w-full max-w-3xl items-center px-4 py-4">
          <Wordmark />
        </div>
      </header>
      {children}
    </div>
  );
}
