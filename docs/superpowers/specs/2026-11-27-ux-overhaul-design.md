# UX overhaul: every task is a page, buttons not links

**Status: approved by the owner 2026-11-27 ("whole website, best experience, buttons not links").
Built in phases, local first; commit, push and hosted changes need the owner's approval.**

## Problems today

- The admin project page is one long page (about 450 lines plus a dozen panels) with expanders and
  "show form" toggles; editor project tabs are a query string (`?tab=`); many actions are text links.
- After an action the success text often disappears; there is no consistent "what do I do next".

## Principles

1. **Every task and every part of a project is its own route** (back button, bookmarks, shared links
   work). No in-page expanders for tasks; forms open as a side panel (Sheet) or their own page.
2. **One obvious next step per screen**: a large primary button derived from the real state (pure,
   tested function), plus secondary actions as real buttons. Links are for navigation inside text only.
3. **Consistent building blocks** in `src/components/workspace/`: `PageHeader` (breadcrumbs, title,
   status chips, primary action slot, Back), `SectionNav` (route-based tabs rendered as buttons,
   horizontally scrollable at 375px, `aria-current`), `ActionCard` / `StatTile` (count + label + button),
   `StatusChip` (text and icon, never colour alone), `EmptyState` with an action, `ConfirmDialog`,
   and a persistent `ActionBanner` for the result of an action (survives the redirect).
4. Mobile first (375px), 44px touch targets, visible focus, keyboard operable, loading, empty and error
   states everywhere. Reuse the existing shadcn/base-ui components and tokens; no new dependency
   without a stated reason.
5. Behaviour, authorisation, money and approval logic are unchanged: panels move, they are not
   rewritten. The database is not touched.

## Phases

- **UX-1 (first):** the shared components; the admin project workspace
  (`/admin/projects/[id]` becomes an overview with a persistent header and sub-routes: brief,
  editor and offer, pay and billing, submissions, video review, client updates, activity); the admin
  dashboard as a "needs your attention" queue (counts with one button each: new inquiries,
  applications to review, deposits to verify, submissions waiting, new review comments, payments due).
  Old URLs and in-app links (notifications, activity, other pages) keep working or are updated.
- **UX-2:** editor area: project tabs become real routes, dashboard "what to do next" cards,
  Feedback and Opportunities lists as clickable rows.
- **UX-3:** client area: project sub-pages (overview, updates, payments, review), dashboard cards,
  "New project" as a clear button.
- **UX-4:** landing page updated for what is built (lead: handled separately).

## Tests

Pure `next step` function unit-tested for every status; route tests for each new sub-route; the
existing e2e tests that drive project pages are updated, not weakened; 375px no-horizontal-scroll
checks; accessibility basics (labels, focus, aria-current).
