import { cleanupE2eData } from "./local-stack";

// Runs after the dev server is up: clears leftovers from an aborted run, then requests the pages
// the signed-in tests use so `next dev` compiles them before the first timed sign-in.
const WARM_PATHS = [
  "/inquire",
  "/sign-in",
  "/editor",
  "/mfa",
  "/admin",
  "/editor/earnings",
  "/editor/opportunities",
  "/admin/earnings",
  "/client/sign-in",
  "/admin/clients",
  "/client/projects/new",
  "/client/requests",
  "/admin/inquiries",
  "/admin/projects",
  // UX-1 admin project workspace (a made-up id; only compiling matters here).
  ...["", "/brief", "/editor", "/pay", "/submissions", "/review", "/client", "/activity"].map(
    (s) => `/admin/projects/6f3c2d1e-0b4a-4c6d-8e9f-1a2b3c4d5e6f${s}`,
  ),
  // UX-2 editor project workspace and lists.
  "/editor/projects",
  "/editor/feedback",
  ...["", "/brief", "/submissions", "/feedback", "/files", "/pay", "/activity"].map(
    (s) => `/editor/projects/6f3c2d1e-0b4a-4c6d-8e9f-1a2b3c4d5e6f${s}`,
  ),
  // Phase 2a review page (an unknown token renders the "not available" state).
  `/review/${"A".repeat(43)}`,
];

export default async function globalSetup() {
  cleanupE2eData();
  const base = "http://localhost:3000";
  for (const path of WARM_PATHS) {
    try {
      await fetch(`${base}${path}`, { redirect: "manual", signal: AbortSignal.timeout(60_000) });
    } catch {
      // Warming is best effort; the tests still run (and wait) if a page is slow.
    }
  }
}
