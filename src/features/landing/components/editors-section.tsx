import Link from "next/link";

import {
  container,
  ctaPrimary,
  ctaSecondary,
  ctaSize,
  eyebrow,
  sectionLead,
  sectionTitle,
} from "@/features/landing/styles";

// "For editors": what the editor workspace actually does today (Phase 1 of the editor workspace,
// docs/EDITOR_WORKSPACE_ARCHITECTURE.md). Every point is built. Client names, client prices and
// billing are never shown to editors, and nothing here promises features that do not exist yet.
const POINTS = [
  {
    title: "Your projects in one place",
    body: "See every project you are assigned, with its status, deadline and what is waiting on you.",
  },
  {
    title: "Offers, never bids",
    body: "The studio offers you the work. You accept, decline or counter, and your pay is agreed before any editing starts.",
  },
  {
    title: "Feedback and revisions, organised",
    body: "Change requests from every project appear in one list, with the reason and where each one stands.",
  },
  {
    title: "Clear pay status",
    body: "Follow each payment milestone from agreed to paid. Client prices and billing stay with the studio.",
  },
];

export function EditorsSection() {
  return (
    <section
      id="for-editors"
      aria-labelledby="for-editors-title"
      className={`${container} scroll-mt-20 py-20 lg:py-28`}
    >
      <div className="grid gap-12 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:gap-16">
        <ul className="grid gap-4 sm:grid-cols-2 lg:order-1">
          {POINTS.map((point) => (
            <li key={point.title} className="bg-secondary/70 grid gap-1.5 rounded-2xl border p-5">
              <h3 className="font-landing-sans text-lg font-bold tracking-[-0.02em]">
                {point.title}
              </h3>
              <p className="text-muted-foreground font-light">{point.body}</p>
            </li>
          ))}
        </ul>
        <div className="grid content-start gap-5 lg:order-2">
          <p className={eyebrow}>For editors</p>
          <h2 id="for-editors-title" className={sectionTitle}>
            A workspace built for the work, not the chasing.
          </h2>
          <p className={`${sectionLead} max-w-[48ch]`}>
            Apply with your portfolio. Approved editors get a workspace where assignments, feedback
            and pay status are always in view.
          </p>
          <div className="flex flex-col gap-3 pt-2 min-[420px]:flex-row">
            <Link href="/apply" className={`${ctaPrimary} ${ctaSize.lg}`}>
              Join as an editor
            </Link>
            <Link href="/editors" className={`${ctaSecondary} ${ctaSize.lg}`}>
              How applying works
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
