/** Skeleton for a workspace section while its per-request data loads (no layout jump). */
export function SectionLoading({ label = "Loading…" }: { label?: string }) {
  return (
    <div role="status" aria-live="polite" className="grid gap-6">
      <span className="sr-only">{label}</span>
      <div aria-hidden className="grid gap-6 motion-safe:animate-pulse">
        <div className="bg-muted h-40 rounded-xl" />
        <div className="bg-muted h-24 rounded-xl" />
      </div>
    </div>
  );
}

/** Skeleton for a PageHeader (breadcrumbs, title, chips and section tabs). */
export function HeaderLoading() {
  return (
    <div aria-hidden className="grid gap-4 motion-safe:animate-pulse">
      <div className="bg-muted h-9 w-40 rounded-md" />
      <div className="bg-muted h-8 w-72 max-w-full rounded-md" />
      <div className="bg-muted h-6 w-48 rounded-full" />
      <div className="bg-muted h-11 rounded-md" />
    </div>
  );
}
