---
title: "Admin video review: one screen"
template: ux-quick
label: "Quick UX Spec"
version: 1.0.0
category: ux-product
companions: [EXPERIENCE.md]
sources:
  - docs/UX_AUDIT_ADMIN.md
  - docs/DESIGN_SYSTEM.md
  - docs/WORKFLOWS.md
status: draft
created: 2026-12-10
updated: 2026-12-10
---

# Admin video review: one screen

## Table of Contents

- [Goal and surfaces](#goal-and-surfaces)
- [Key flow](#key-flow)
- [States and microcopy](#states-and-microcopy)
- [Visual direction and mockups](#visual-direction-and-mockups)
- [Open questions](#open-questions)

## Goal and surfaces

Cut the admin's review of one submitted video from three pages and two forms to one screen:
start the review, handle comments, decide. The contract is [EXPERIENCE.md](EXPERIENCE.md), which
wins over this summary and the mockup. Surface: the `Submissions` page version card, desktop
first, working at 375px. Input: [the admin audit](../../docs/UX_AUDIT_ADMIN.md) (findings 4 to 8).

## Key flow

Ahash opens the next step, pastes one Drive link, presses Start review, copies the client link,
approves or rejects each comment on its row, then approves the version or requests changes from a
bar at the bottom. Details and the failure branch are in [EXPERIENCE.md](EXPERIENCE.md#key-flow).

## States and microcopy

Twelve states with exact wording (empty, loading, Drive error, no comments, comments waiting,
moderated, change request sent, approve confirmation, closed, archived, load error) are in
[EXPERIENCE.md](EXPERIENCE.md#states-and-microcopy).

## Visual direction and mockups

Inherits the existing light theme and shadcn components from `docs/DESIGN_SYSTEM.md`; no new
tokens. Purple only on the one primary action. Clickable mockup:
[mockups/review-screen.html](mockups/review-screen.html).

## Open questions

1. Admin player with timeline markers on this screen: second slice, needs the owner's yes.
2. Emailing the link to the client: later.
3. Does Approve all reach older versions' comments: assumed no.
