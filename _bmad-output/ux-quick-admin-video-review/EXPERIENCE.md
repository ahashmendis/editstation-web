---
title: "Admin video review: one screen"
status: draft
created: 2026-12-10
updated: 2026-12-10
form-factor: web, desktop first, works at 375px
design-system: docs/DESIGN_SYSTEM.md (light theme per the 2026-11-16 owner update; shadcn base-nova)
---

# Admin video review: one screen

Wins over the mockup on any conflict. Database rules, pay rules and revision rules are unchanged;
this only changes how the same actions are grouped, defaulted and shown.

## Goal and surfaces

The admin reviews an editor's submitted version, shares a preview with the client, handles the
client's timecoded comments and decides (approve, or request changes) without leaving one screen.

| Surface                          | Role                                                                           |
| -------------------------------- | ------------------------------------------------------------------------------ |
| `Submissions` page, version card | The one working screen. Everything below lives here.                           |
| `Video review` page              | Kept for link management, closing a review and history. Reached from the card. |
| Client review page               | Unchanged for the client.                                                      |

## Key flow

Protagonist: Ahash, the studio admin, with one submitted version waiting.

1. **Entry.** The project's "Review version 1" next-step button opens the Submissions page at the
   version card.
2. **Context at a glance.** The card shows who submitted it and when, the editor's notes and export
   details, and the editor's file link.
3. **Start the review (once per version).** One field: "Preview link (Google Drive)". Press
   **Start review**. [ASSUMPTION: the video length is read from Drive; the frame rate stays empty
   unless entered, and the database already accepts both as empty.] Label, instructions, deadline
   and frame rate sit under **More options**.
4. **Share.** The first client link is created in the same step and shown with **Copy link**. It is
   shown once, as today.
5. **Comments arrive.** Each comment is a row: timecode, reviewer name, words. Buttons on the row:
   **Approve** (instruction pre-filled with the reviewer's own words, editable) and **Reject**
   (asks for a short internal reason). **Edit instruction** opens the existing panel.
   **Approve all** approves every comment still waiting.
6. **Decide.** A bar at the bottom holds the decision:
   - **Approve version**: one confirmation, no extra form.
   - **Request changes (N comments attached)**: opens a short sheet. Feedback and reason are
     pre-filled from the approved comments, the type defaults to "Client revision", the approved
     comments are already ticked. Every field stays editable and the server checks it as before.
7. **Climax.** Approving moves the project to approved and sends the editor's pay for approval;
   the card says so in one line and offers **Complete project** and **Issue balance invoice**.

Failure branch: if the Drive file cannot be opened at step 3, the field shows the reason and the
review is not created.

## States and microcopy

| State                       | What shows                                                            | Copy                                                                                                                            |
| --------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| No version submitted        | Empty state with link to Editor section                               | "No version yet. It appears here when the editor submits one."                                                                  |
| Submitted, no review        | Card with the single link field                                       | Label "Preview link (Google Drive)". Hint "Share it as Anyone with the link. We read the length for you." Button "Start review" |
| Starting                    | Button disabled with progress                                         | "Starting review…"                                                                                                              |
| Drive link cannot be read   | Inline error under the field                                          | "We couldn't open this file. Check that it is a video shared with Anyone with the link."                                        |
| Review open, no comments    | Link row and an empty comment area                                    | "No comments yet. You'll be notified when the first one arrives."                                                               |
| Comments waiting            | Count chip and **Approve all (N)**                                    | "N comments to moderate"                                                                                                        |
| Comment approved / rejected | Row changes state; status chip with text and icon, never colour alone | "Approved for the editor" / "Rejected"                                                                                          |
| All moderated               | Decision bar enabled with counts                                      | "3 approved, 1 rejected"                                                                                                        |
| Request changes sent        | Success banner                                                        | "Change request sent to the editor with 3 comments."                                                                            |
| Approve confirmation        | Dialog                                                                | "Approve this version? The project moves to approved and the editor's pay is sent for approval."                                |
| Review closed               | Comments read-only, link row shows "Closed"                           | "Review closed. The links still open the video but take no more comments."                                                      |
| Project archived            | Everything read-only                                                  | "Archived projects are read-only."                                                                                              |
| Load error                  | Card-level alert with retry                                           | "This review could not be loaded. Reload the page."                                                                             |

## Interaction primitives

- One primary button per area: **Start review** before a review exists, then the decision bar.
- Inline comment actions work without opening a panel; only editing the wording opens one.
- Actions stay in place: after approving a comment the list updates, focus stays on the row.
- The decision bar stays visible at the bottom while the comment list scrolls; at 375px it
  becomes two stacked full-width buttons and never covers the last comment.

## Accessibility floor

Every control has a text label; status never by colour alone; visible focus ring (`--ring`);
dialogs and sheets are keyboard-operable and return focus to their trigger; touch targets at least
44px on mobile.

## Decisions for the owner

1. Admin player on this screen (Frame.io style: watch the video, click a comment's timecode to
   jump to it, see markers on a timeline). [ASSUMPTION: yes, as a second slice after this one,
   reusing the existing download-then-play player.] Recommended; needs your yes.
2. Emailing the review link to the client from the app. Not in this slice; copy first.
3. Whether **Approve all** also applies to comments the client left on older versions. [ASSUMPTION:
   no, only the version on screen.]
