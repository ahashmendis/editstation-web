import type { Metadata } from "next";
import { Suspense, type ReactNode } from "react";

import { AppShell } from "@/components/app-shell/app-shell";
import type { NavEntry } from "@/components/app-shell/nav-links";
import { Loading } from "@/components/auth-shell";
import { requireClient } from "@/lib/auth/access";
import { NO_INDEX } from "@/lib/seo/site";

// Private area: never indexed.
export const metadata: Metadata = { robots: NO_INDEX };

// Client navigation, grouped (UX-3): no editor, notification or profile links (none exist for
// clients yet). The logo goes to /client.
const CLIENT_NAV: NavEntry[] = [
  {
    group: "Projects",
    items: [
      { href: "/client", label: "Overview", icon: "dashboard", exact: true },
      { href: "/client/projects", label: "My projects", icon: "projects" },
      { href: "/client/projects/new", label: "New project", icon: "newProject" },
    ],
  },
  {
    group: "Requests",
    items: [{ href: "/client/requests", label: "My requests", icon: "inquiries" }],
  },
  {
    group: "Payments",
    items: [{ href: "/client/payments", label: "Payments", icon: "payments" }],
  },
];

// Client area: an account with an active client_users membership. UI gate only; every client_*
// database function re-checks the membership on each call (the real boundary).
export default function ClientLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<Loading />}>
      <ClientGate>{children}</ClientGate>
    </Suspense>
  );
}

async function ClientGate({ children }: { children: ReactNode }) {
  await requireClient();
  return (
    <AppShell area="Client" items={CLIENT_NAV} homeHref="/client" showNotifications={false}>
      {children}
    </AppShell>
  );
}
