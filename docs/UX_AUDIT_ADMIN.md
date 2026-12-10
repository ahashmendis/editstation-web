# Admin UX audit (2026-12-10)

Status: draft for owner approval. Nothing here is built. Method: read the code (`next-step.ts`,
`sections.ts`, the dashboard, the submission and review forms) and the 2026-12-07 live test of one
project. A live walk as admin still needs an MFA admin session in the browser (not done yet).

## What already works

- The admin dashboard has "Needs your attention" cards, each opening the matching list.
- Every project shows one next-step button and who the project is waiting on.
- A project is split into eight pages: Overview, Brief, Editor, Pay and billing, Submissions,
  Video review, Client updates, Activity.

## The real problem

One project passes through about fifteen admin actions on five pages, and the next-step button
only points at a page, not at the action. The admin keeps re-finding the control.

Order from "editor confirmed" to "paid":

1. Agree project terms (Pay and billing)
2. Set the client price (Overview > Edit details)
3. Create client milestones (Pay and billing)
4. Issue the deposit invoice (Pay and billing)
5. Record the deposit (Pay and billing)
6. Verify the deposit (Pay and billing)
7. Review the editor's interpretation, if one is required (Editor)
8. Start work, or wait for the editor (Editor)
9. Review the submission (Submissions)
10. Prepare a review copy outside the app, paste its link, length and frame rate (Video review)
11. Create a review link, copy it, send it to the client by hand (Video review)
12. Moderate each client comment (Video review or Reviews queue)
13. Fill in the review form: outcome, feedback, classification, reason, comments (Submissions)
14. Approve, then confirm the dialog (Submissions)
15. Complete the project, issue the balance invoice, verify the balance (Submissions, Pay)

## Findings, worst first

| #   | Problem                                                                                                                    | Why it hurts                                                       | Proposed fix                                                                                                                                          |
| --- | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | "Set the client price" opens the same page and does nothing                                                                | A dead button in the middle of the main flow                       | Make the button open the Edit details sheet (query parameter), with a test                                                                            |
| 2   | Steps 1 to 3 are three separate screens that each need the previous one                                                    | The admin cannot see the whole deal at once                        | One "Set up the deal" panel: terms, client price and the two milestones together, using the existing rules (no rule changes)                          |
| 3   | The next-step button names a page, not an action                                                                           | You land on a long page and look for the control                   | Open the page scrolled to, and with focus on, the exact card (anchor per step)                                                                        |
| 4   | Review setup (step 10 and 11) asks for link, label, instructions, deadline, length and frame rate before the first comment | Most of it can be read from the video or defaulted                 | Prefill from the submission link and the player's own metadata; show only the Drive link, defaulting everything else; create the first link in one go |
| 5   | The review link is shown once and sent by hand                                                                             | Easy to lose; no record of who got it                              | Copy button plus an optional "email this to the client" action that uses the existing email system                                                    |
| 6   | Comment moderation, review form and approval live on three pages                                                           | Feedback and the decision are not seen together                    | One review screen per version: video and timeline, comments, and the decision buttons (Approve, Request changes) together                             |
| 7   | The review form has four required fields for a change request                                                              | Heavy for the common case                                          | Default the classification, prefill the reason from the ticked comments, keep the fields editable                                                     |
| 8   | Approval needs a separate confirm dialog on top of the form                                                                | Two steps for one decision                                         | Keep one confirmation, on the decision button itself                                                                                                  |
| 9   | Start work waits for a manual click even when all conditions are met                                                       | A pure wait between two obvious steps                              | Offer "Start now" on the project header when the gate is ready                                                                                        |
| 10  | Dashboard shows pilot metrics and charts under the work list                                                               | Mixes "what do I do" with "how are we doing"                       | Move metrics to their own page; keep the dashboard as a to-do list                                                                                    |
| 11  | Test projects cannot be archived while an assignment is active                                                             | Clean-up needs several steps and, for a test, creates a pay record | Allow archive of a project flagged as test, with the assignment closed in the same step (needs your decision: it touches pay rules)                   |

## Not changing

Deposit verification, the start gate, pay approval, revision rules and every database check stay as
they are. This is about how the same rules are presented, grouped and defaulted.

## Proposed order

1. Quick fixes: 1, 3, 9 (small, no schema change).
2. Review in one screen: 4, 5, 6, 7, 8 (the video flow you called out).
3. Set up the deal: 2.
4. Dashboard: 10.
5. Item 11 only if you decide it.

Then the same audit for the editor and the client.
