# Workflows and Lifecycles

Derived from KB §5, §6, §10 and the owner clarification of 2026-11-11. Statuses must be Postgres
enums, not free-form strings. Anything marked **PROPOSED** needs owner approval before migration.

## 1. Client inquiry workflow _(2026-11-11)_

1. Client/agency submits the public inquiry form (no account).
2. Inquiry is recorded in `client_inquiries` (never in `projects`).
3. Admin views and manages it in the admin dashboard.
4. Lenscape reviews and contacts the potential client (outside the app or by email; KB §17.6).
5. Scope, pricing and deadlines are discussed.
6. If confirmed, an admin **manually** converts it into a project. The project's internal record
   links back to the inquiry; the inquiry is marked converted.

**Inquiry statuses (decision N, 2026-11-11; implemented in Phase 3):**

| Status          | Meaning                                             |
| --------------- | --------------------------------------------------- |
| `new`           | Submitted, not yet looked at                        |
| `reviewing`     | Admin is assessing it                               |
| `contacted`     | Lenscape has reached out to the client              |
| `in_discussion` | Scope/pricing/deadline being negotiated with client |
| `converted`     | Admin created a project from it (terminal)          |
| `declined`      | Lenscape will not take the work (terminal)          |
| `closed`        | No response / client withdrew (terminal)            |
| `spam`          | Junk submission; excluded from metrics (terminal)   |

`converted` is set only by `admin_convert_inquiry` (implemented in Phase 4); admins can reopen declined/closed/spam inquiries.

**Conversion (Phase 4):** the "Convert to project" form on the inquiry page calls `admin_convert_inquiry` for inquiries in `new`/`reviewing`/`contacted`/`in_discussion`. One transaction: match the client by `lower(btrim(email))` among unmerged clients (or create one from the inquiry, or use a chosen `client_id`; an archived match fails `ES409`), create a `draft` project prefilled from the inquiry (brief type required), `project_internal` with `source_inquiry_id`, brief version 1, then set the inquiry to `converted` with `converted_project_id`. Any error rolls everything back. Client price is never copied from the budget label.

## 2. Editor registration and verification _(2026-11-11; question D resolved)_

1. Register with email + password (Supabase Auth). Email verification is required (decision R, 2026-11-11).
2. A database trigger creates the user's profile with **no access**. It never reads a role from
   sign-up metadata (that metadata is user-controlled).
3. Applicant fills in the application (draft), then submits it.
4. Admin reviews; may request more information or a practical test.
5. Admin approves and activates (sets level and specialisations), or rejects.
6. An active editor can later be suspended (temporary) or revoked (permanent) by an admin.

**DECIDED (L, 2026-11-11) and implemented in Phase 2: two separate status fields.** The application's review progress
and the person's editor access are different things: an approved editor can later be suspended
without their application becoming "un-approved".

Application status (`editor_applications.status`):

| Status           | Meaning                          | Set by             |
| ---------------- | -------------------------------- | ------------------ |
| `draft`          | Being filled in                  | applicant          |
| `submitted`      | Pending verification             | applicant (submit) |
| `under_review`   | Admin has started review         | admin              |
| `info_requested` | Admin asked for more information | admin              |
| `test_requested` | Admin asked for a practical test | admin              |
| `approved`       | Accepted (terminal)              | admin              |
| `rejected`       | Declined (terminal)              | admin              |
| `withdrawn`      | Applicant withdrew (terminal)    | applicant          |

From `info_requested`/`test_requested` the applicant's response returns it to `under_review`.

Editor access status (`editor_profiles.access_status`):

| Status      | Editor dashboard and work access | Set by                           |
| ----------- | -------------------------------- | -------------------------------- |
| `none`      | No (all applicants start here)   | system                           |
| `active`    | Yes                              | admin approval/reactivation only |
| `suspended` | No; reversible                   | admin                            |
| `revoked`   | No; permanent                    | admin                            |

How the owner's six states map onto this:

| Owner state              | Application status                                   | Access status |
| ------------------------ | ---------------------------------------------------- | ------------- |
| Registered applicant     | none yet, or `draft`                                 | `none`        |
| Application pending      | `submitted`                                          | `none`        |
| Application under review | `under_review` / `info_requested` / `test_requested` | `none`        |
| Approved editor          | `approved`                                           | `active`      |
| Rejected applicant       | `rejected`                                           | `none`        |
| Suspended editor         | `approved`                                           | `suspended`   |

Approval sets both fields in one admin-only database function, so they cannot drift apart.
Re-application after rejection (decision M): only an admin can reopen a rejected application; the applicant cannot re-apply on their own, and each attempt is a separate record.

## 3. Project workflow (KB §5)

_Admin screens (UX-1, 2026-11-27): each step below is done on a section of the admin project
workspace (`/admin/projects/<id>` and its `/brief`, `/editor`, `/pay`, `/submissions`, `/review`,
`/client`, `/activity` sub-routes); "the admin project page" in older notes below means that
workspace. The header's next step is derived from the real states by `nextStep()`
(`src/features/projects/next-step.ts`); it only points to the section, the database still decides._

1. Admin creates project (from scratch, or by converting an inquiry), selects brief type.
2. Adds deliverables, footage, instructions, references.
3. Sets proposed compensation and deadline.
4. Invites an editor, or makes the project available only to eligible active editors.
5. Editor reviews (what they can see before assignment: OPEN_QUESTIONS B); may ask questions or
   counteroffer.
6. Complex reference/creative jobs: editor submits an interpretation.
7. Editor confirms brief, deliverables, deadline, agreed compensation.
8. Admin confirms the assignment (selection between several editors: OPEN_QUESTIONS C).
9. Editing begins → submission → admin review against brief and references.
10. Approve, or request revision → completed → payment recorded.

**Phase 4 statuses (admin-driven):** `draft` to `open` (needs a ready brief; sets `first_opened_at` once), `open` to `draft`, `draft`/`open` to `cancelled`, `draft`/`open` to `on_hold` and back only to the status held (`status_before_hold`). Cancelled and archived projects refuse edits (`ES409`). `assigned` is set by Phase 6 confirmation and `in_progress` only by the Phase 7 start functions; `in_review`, `revision_requested`, `approved` and `completed` are set only by the Phase 8 functions. `on_hold` from `assigned`/`in_progress`/`in_review`/`revision_requested` stays refused; cancellation is allowed from all four.

**Phase 8 (submissions and review, on branch):** submit (`in_progress`/`revision_requested` → `in_review`; needs the Phase 7 gate) → review: `approved` (project → `approved`, the editor's `not_due` payment → `pending_approval`), `revision_requested` (client revision or editor correction), `scope_change_required` (scope change) or `rejected_needs_discussion` (request opens `disputed` until the admin classifies it); all non-approved outcomes → `revision_requested`. Admin then completes (`approved` → `completed`). Assignment stays `in_progress`. Revision: `requested` → `acknowledged` → `in_progress` → `resubmitted` → `approved`; `disputed` → `requested`. Only client revisions take a round (`beyond_allowance` past `revision_allowance`); no extra pay or late penalty is computed (F, KB5). **Superseded by decision F (2026-11-15):** the single `revision_allowance` integer (default 3, editable until cancel/archive) becomes a per-project policy agreement; see §3a. Reassignment is allowed from `in_review`/`revision_requested` (project → `open`).

**Brief versioning (Phase 4):** before first opening, version 1 is edited in place. After it, any content change (brief text, deliverables, references) creates version n+1 with a snapshot and a required change summary; versions are never overwritten. A new version carries `requires_reacknowledgement` (set by the admin; forced `true` when deliverables change). Deadline and proposed-pay changes do not bump the version in Phase 4.

**Phase 6 assignment lifecycle (as built, pending owner review):** the admin invites active
editors to an open project (`admin_grant_project_access`) and makes a pay offer
(`admin_make_offer`, amount required, one currency per assignment). From `offered` the editor
accepts (agreed amount = offer), declines or counters (`counteroffer_pending`); the admin answers a
counter with accept, a new amount (back to `offered`) or decline. The admin may withdraw from
`offered`/`counteroffer_pending`/`accepted`. `admin_confirm_assignment` needs `accepted`, an open
project and an active editor: it sets `confirmed`, the project `assigned`, every other live
assignment `not_selected`, and revokes every other editor's access. `admin_reassign` sets the
confirmed row `reassigned`, the project back to `open`, and revokes that editor's access.
Terminal states: `declined`, `withdrawn`, `not_selected`, `reassigned`; a new offer afterwards
creates a new row. Offers and responses are refused while the project is `on_hold`. Phase 7 adds
`confirmed → in_progress` (gated start) and `in_progress → reassigned | withdrawn`; reassign,
withdraw/revoke ("use reassign") and the revoke checklist treat `in_progress` like `confirmed`.

### Brief confirmation (KB §5.1)

Store editor, project, timestamp, confirmed brief version, deadline, deliverables, compensation,
status. A material brief change increments the version and may require re-acknowledgement.

**Phase 7 order and gate (as built, pending owner review; spec call 1 flagged).** Decision B shows
the full brief only after admin confirmation, so the KB's steps run 8 → 6 → 7 → 9: the admin
confirms the assignment (Phase 6, selection and pay approval); then, where
`requires_interpretation`, the editor submits an interpretation and the admin accepts it or asks
for changes (new submission per round); then the editor confirms the brief, sending the version,
deadline and pay they saw (copied into an immutable `brief_confirmations` row; a mismatch is
refused); then the editor (or an admin on their behalf) starts work: assignment `confirmed →
in_progress`, project `assigned → in_progress`. The KB's step-8 intent ("nothing starts until the
admin approved") is kept by the gate: start needs admin-approved pay, an accepted interpretation
where required, and a confirmation of the current version without drift. Database triggers enforce
it for every path.

Re-acknowledgement and drift: a new brief version with `requires_reacknowledgement = false` carries
the latest confirmation forward (recorded as a `carried_forward` row) when it was for the previous
version; with `true` the editor must confirm again, and an accepted interpretation from before that
version is no longer valid. A changed (or cleared) deadline or agreed pay after confirmation also
requires re-confirmation (spec call 6, flagged). After start, a material change does not move the
assignment back; the gate turns not ready and Phase 8 submissions must require `ready`.

## 3a. Target workflows from the 2026-11-15 decisions (KB7, F, KB9; not built)

These describe the agreed target. The built behaviour above differs where noted; the list of
changes is in `docs/DATABASE_SCHEMA.md` ("Planned changes from the 2026-11-15 decisions").

**Assets (KB7).** _Built in Phase 12B (branch, pending owner review). Implementation notes: the
admin verifies only when no report is open; resolving the last open report returns an
`inaccessible` asset to `awaiting_access`; an editor's "I can open this" is shown to the admin as a
hint and never verifies; confirming removal closes the share._

1. The admin records each client-provided Google Drive or Dropbox link: name, description,
   provider, access instructions. Status starts `awaiting_access`.
2. When an editor is confirmed, the admin asks the client to share the folder with that editor's
   Google/Dropbox account (preferred) and records the share and its access type
   (`editor_account` or `anyone_with_link`; the latter is flagged with a security warning).
3. The editor opens the link and marks it accessible, or reports it inaccessible with a short
   note. A report notifies the admin and sets the asset to `inaccessible` until resolved. A working
   URL alone never counts as verified.
4. The admin follows up with the client and marks it `verified` once the editor confirms access.
5. At unassignment or close, the access-revocation checklist lists every client share. The admin
   requests removal from the client and records `removal_requested` then `removal_confirmed`;
   ending the assignment never marks access as removed.

**Revision policy (F).** _Built in Phase 12A (branch, pending owner review): steps 1-2 via
`project_terms` (Terms card on the admin project page; an editor cannot be confirmed until terms
are agreed). Steps 3-4 built in Phase 12D part 2 (branch, pending owner review): the admin marks a
chargeable client revision "extra pay required" and offers extra pay; a scope change needs a
drafted, sent and client-accepted quote (the admin records the answer and enters the client due
date; no default) plus the editor's accepted offer. The block is enforced in the database for
acknowledge, start and resubmit. The scope offer is made only after the client accepts the
quote, and a begun request cannot be reclassified as a scope change. A declined offer leaves the admin a new offer, clearing the
requirement, or reassignment (withdrawing a change request has no status and is not built). An
accepted offer is its own payment row, payable at once (due editor pay days later). A chargeable
round's client charge comes from the terms with an admin due date._

1. Before the project opens to editors, the admin sets the policy (the form pre-fills 3 included rounds): included rounds (0..n) or
   chargeable from round 1 (0 included rounds; F3 confirmed these are the same), plus the client charge per additional round when known.
2. The policy is recorded as a versioned agreement on the project. Once work begins (assignment
   `in_progress`), changing it requires a new recorded agreement version with a reason; the old
   version stays.
3. Review classifies each request as editor correction, client revision or scope change. Client
   revisions count against included rounds; past them, each is flagged chargeable at the agreed
   charge. Scope changes create a separate quote record, never a revision round.
4. Extra editor pay (F2): before a chargeable round that needs extra work, or a scope change,
   begins, the admin offers the editor an adjustment (scope: agreed with the revised client price);
   the editor accepts or declines in the app. The extra work is blocked until it is accepted.

**Payments (KB9).**

0. _(Phase 12A builds the terms record: revision policy, editor milestone shares, cancellation
   schedule and day counts; client milestones arrive in 12C.)_ Before production the admin records
   the project's agreed terms as one auditable agreement:
   client milestones (default 50/50), revision policy, cancellation/kill-fee schedule, and the day
   counts (defaults: deposit 14 days, balance 7 days after completion, editor payment within 7
   days, late-balance protection 14 days). Later changes are new agreement versions.
1. _(Built in Phase 12C, pending owner review: client milestones, invoice, record, verify,
   extend, auto-hold. The rule acts from the calendar day after the due date in the business
   timezone; extending releases the hold; the admin can also resume or cancel. The admin issues
   the balance invoice at approval.)_ Client: the deposit invoice is issued; the admin records the transfer and verifies receipt. If
   unverified 14 days after issue, the project goes on hold automatically and the admin extends or
   cancels. The balance is due 7 days after the completion/approval milestone.
2. Start gate: editor accepted, pay agreed, brief confirmed **and** client deposit verified
   _(built in Phase 12C; the editor sees "Waiting for the client deposit")_.
3. _(Built in Phase 12D part 1, pending owner review; the payout-account check is built in 12E: see
   "Payout details" below. Due date =
   business date it became payable + editor pay days; the admin may still change it.)_ Editor milestone 1 (default 50%) becomes payable when the deposit is verified and the
   assignment confirmed; milestone 2 when the project is approved and the client balance is
   verified, or 14 days after the balance fell due if still unpaid (Lenscape carries the risk),
   unless a dispute applies. Each is paid within 7 days of becoming payable, after the admin
   verifies the transfer, to a verified payout account (E).
4. _(Built in Phase 12D part 1: fixed labels only; hold reasons stay admin-only.)_ Editors see each milestone's status, including "Waiting for client payment"; never client
   amounts.
5. _(Built in Phase 12D part 1: the admin splits the milestone; the editor sees "Under review" on
   the disputed part.)_ Dispute on final delivery: only the disputed portion of milestone 2 goes on hold.
6. _(Built in Phase 12D part 2, pending owner review: `admin_settle_cancellation`, Cancellation
   settlement card on the admin project page.)_ Cancellation: apply the agreed schedule; the editor is paid for completed work plus any kill
   fee; overpayments are reversed (audited); the client is refunded the unused portion. As built:
   the stage is the project status at cancellation (on hold from assigned = assigned); editor
   earned = agreed pay x the stage's editor percentage plus accepted extra pay in full (the admin
   may change it with a reason, never below the extra pay); extra pay rows stay as they are (paid
   or payable); unpaid milestones become `cancelled`; a settlement row pays any milestone
   shortfall or partial reversals record a milestone overpayment (recovery outside the app); refund rows return
   verified deposit and balance money above the client charge (client price x the stage's client
   percentage), verified like any transfer; a remaining client debt is only recorded. Settling
   cancels the project in the same step. Minimal rule for when it applies: a confirmed or
   in-progress editor **and** a schedule row for the stage; then the plain cancel is refused.
   Without a schedule (e.g. backfilled terms) or without a confirmed editor the plain cancel keeps
   the Phase 9 behaviour (unpaid rows on hold). Reassignment (not cancellation) keeps the Phase 9
   hold on the ended editor's unpaid payments for the admin to resolve, and a later plain or
   settled cancel does not settle them (owner to confirm). Extra-work client payments are
   excluded from the refund calculation.
7. Every milestone keeps amount, currency, due date, transfer reference and verification status.

## 4. Status sets as written in the knowledge base

**Project (§10.1):** Draft · Open/Available · Invited · Negotiation · Awaiting editor confirmation ·
Assigned · In progress · Submitted for review · Revision requested · Approved · Completed ·
Cancelled/On hold.

**Assignment (§10.2):** Offered · Counteroffer pending · Accepted · Confirmed by admin · In progress ·
Declined · Withdrawn · Reassigned.

**Revision (§10.3):** Requested · Acknowledged · In progress · Resubmitted · Approved ·
Disputed/scope clarification.

**Submission review outcome (§6.2):** Approved · Revision requested · Rejected/needs discussion ·
Scope change required.

**Payment:** §8.2 and §10.4 differ; see OPEN_QUESTIONS I for the comparison and recommendation.

## 5. Coarse project status, negotiation on the assignment (decision J, adopted 2026-11-13)

Project: `draft` → `open` → `assigned` → `in_progress` → `in_review` ⇄ `revision_requested` →
`approved` → `completed`, plus `on_hold` and `cancelled`. The KB's Invited / Negotiation /
Awaiting editor confirmation become **assignment** states, shown on the project screen as labels
derived from its assignments. Reasoning is in OPEN_QUESTIONS J.

## 6. Reassignment / cancellation

A reassignment closes the current assignment (`reassigned`/`withdrawn`) and creates a new one;
history is never overwritten. As built (Phase 6, pending owner review): cancelling a project is
allowed from `draft`, `open`, `assigned` and (Phase 7) `in_progress`; it closes every live assignment as `withdrawn` (with
an admin withdraw history row) and revokes every live access row. `open → draft` is refused once
any access row or assignment exists. Folder shares are not revoked automatically: they appear on
the revoke checklist. Pay consequences: OPEN_QUESTIONS F2 (kill fees) and KB9a (client deposit refunds and editor milestones). Suspending or revoking an
editor with live assignments needs an admin decision per assignment (reassign or keep); the app
should list them rather than act silently. _(Phase 12D part 2: a cancellation with a confirmed
editor and an agreed schedule row for its stage goes through the cancellation settlement instead;
see 3a, Payments step 6.)_

## Open opportunities (B/C amended 2026-11-16; branch `open-opportunities`, pending owner review)

Spec: `docs/superpowers/specs/2026-11-16-open-opportunities-design.md` (approved with every
recommended §7 call). Direct invitations (Editors card) still work without publishing.

1. **Publish:** on an `open`, unarchived project an MFA admin writes a separate editor summary
   (neutral title, deliverables summary, optional service type, deadline, format notes, optional
   shown editor pay, optional closing date). Default: pay hidden. Nothing is copied from the brief
   or client columns.
2. **Interest:** every active editor sees open opportunities on `/editor/opportunities` (with a
   confidentiality notice) and may register interest with an optional proposed rate and short
   note. At most 10 `interested` rows per editor on opportunities still taking interest; no interest on a project where the editor declined
   an offer, was not selected, or already has a live offer. An editor may withdraw while
   `interested` and register again later (a new row). Each new interest notifies admins
   (`interest_registered`).
3. **Choose:** the admin chooses one interested, active editor with the usual offer fields. This
   calls `admin_make_offer` with the admin's amount (the proposed rate never sets pay), so
   negotiation, terms, deposit gate and confirmation are unchanged. The interest becomes
   `selected` (bell `opportunity_selected`), every other interested editor `not_selected` (bell
   `opportunity_not_selected`), and the opportunity `filled`.
4. **Close:** the admin closes it (interested editors become not selected), or the project leaves
   the open stage for good (editor confirmed directly, cancelled, completed, archived), which
   closes it the same way. Draft and on hold only hide it. A passed closing date stops new
   interest; the admin can still choose. Publishing again reopens it with a new summary (editors
   not selected before cannot register again).

Opportunity: `open` → `filled` (editor chosen) | `closed` (admin or project) → `open` (republish).
Interest: `interested` → `withdrawn` | `selected` | `not_selected` (final; rows are never deleted).

## Client area (C1, 2026-11-17, pending review)

Client access: admin invites (on the client record) -> **active** -> admin removes -> **revoked**
(final for that row; a new invitation adds a new row). Progress shown to the client: admin-written
updates (published -> withdrawn, final) plus a status mapped from the project status
(open/assigned: Planning; in_progress/in_review: In production; revision_requested: Revisions in
progress; approved: Finalising; completed: Completed; on_hold: On hold; cancelled: Cancelled).
Draft and archived projects are hidden from clients, and no deadline is shown (a client-facing
date is an open owner item). Users of an archived client lose access until it is restored. A
client account can never apply as an editor. Payment status per client
milestone: Not invoiced yet, Awaiting payment, Received and being confirmed, Paid, Refunded.

**New project (C2a, 2026-11-18, pending review):** a client sends a request from `/client/projects/new`
(the public form's project fields; contact details come from the client's own account and client record). It is a lead in
`client_inquiries` (status `new`, linked to the client) and follows the inquiry workflow in §1;
admins see "From client: X (client account)" and the usual notification. The client follows it
under `/client/requests`: new -> Received; reviewing, contacted, in discussion -> In review;
converted -> Accepted as a project (linked once the project leaves draft); declined, closed, spam
-> Not taken forward. Conversion always links the project to that client. At most 10 requests per
client per 24 hours. Messages are C2b.

## Client video review (Phase 2a, 2026-11-21, pending review)

1. The editor submits a version (existing submissions flow). The admin prepares a **review copy**
   (1080p or smaller H.264, fast start) in Google Drive, shared "Anyone with the link" (RUNBOOKS
   §10).
2. On the admin project page, card **Video review**: the admin picks the version, pastes the Drive
   file link (or a direct https video link), optionally a label, instructions, a review deadline,
   the length and frame rate, and starts the review (session **open**). One open review per
   version; a new version gets its own review.
3. The admin creates a **review link** (expires after 14 days by default, 1 to 90), copies the full
   URL (shown once) and sends it to the reviewer. Several links per review are possible (one per
   reviewer keeps each person's comments separate).
4. The reviewer opens `/review/<token>` with no account, watches the version in EDITSTATION's
   player, pauses and adds timecoded comments (optional display name). They see only their own
   link's comments, as markers on the timeline and as a list.
5. Comments arrive as **awaiting admin** and are listed per version on the admin card with their
   timecode. In 2a they are not classified and not sent to the editor; feedback never changes pay
   or revision allowance. Classification stays **per revision round** (Phase 3 turns approved
   comments into one round through the existing revision rules).
6. The admin can **revoke** a link (stops at once) and **close** the review (links still open the
   video read-only, no more comments). After the review deadline, comments are refused too.
   Expired, revoked and unknown links all show the same "not available" page.

## Review moderation and relay (Phase 3a, 2026-11-28, pending review)

Comment states: `awaiting_admin` -> `approved_for_editor` | `rejected`; `approved_for_editor` ->
`resolved` (only once sent with a round) or `rejected` (only before it is sent); `rejected` |
`resolved` -> `reopened`; `reopened` -> `approved_for_editor` | `rejected` (rejected only if it was
never sent). Nothing changes state automatically (a new version never resolves anything).

1. A new client comment notifies admins once per project until read (`review_comment_new`, daily
   summary email). The dashboard card **Review comments to moderate** counts comments awaiting
   moderation and opens `/admin/reviews` (filters: status, project; each row opens the project's
   Video review page).
2. On the project's **Video review** page the admin opens **Moderate** on a comment: **Approve for
   editor** with an instruction the admin must confirm or edit (pre-filled with the reviewer's
   words; it may not be empty; the original stays as
   written), **Reject** with an internal reason, **Reopen**, **Mark resolved**, or an internal note.
3. On **Submissions**, when reviewing the waiting version with a change request (revision
   requested, rejected / needs discussion, or scope change), the admin ticks the approved comments
   of **that version** to send. The round is created by the existing review logic (type,
   allowance and pay rules unchanged) and the ticked comments are attached to it in the same step;
   if any comment cannot be sent, nothing is saved. Comments can also be attached later to the
   same round only while it is still `requested` (`admin_attach_review_comments`); once the editor
   has acknowledged or started it, further points go with a new change request. Approving a
   version never sends comments. If the approved comments cannot be loaded, the page says so.
4. The editor is told by the existing **Revision requested** notification. On their project's
   **Feedback** page, under the change requests, **Timecoded notes** lists the sent items per
   round: version, timecode, the admin's instruction and status (To do / Resolved), with **Open
   your version N** (their own submission link). No player yet (Phase 3b).
5. When the editor has dealt with an item, the admin marks it **resolved** (or reopens it; a
   reopened item is hidden from the editor until approved again, and stays in its original round).
   The editor's next step still follows the round (acknowledge, start, resubmit), not the items.

## Payout details (decision E; Phase 12E, locked)

1. **Locked (now):** `payout_details_enabled` is off until counsel confirms PDPA handling. Editors
   see "Not available yet" on `/editor/earnings`; nothing can be saved. Before marking an editor's
   payment paid, the admin confirms the payout account outside the app and records "verified
   outside the app" on the payout card (admin and date, no bank data). Without it, mark-paid is
   refused with that instruction.
2. **Turning on (owner, after counsel):** an MFA admin turns the setting on in `/admin/settings`
   (audited). Existing attestations stop counting at once.
3. **Live:** the editor enters holder, bank, branch and account number (unverified; admins are
   notified). The admin phones the editor on a number already held, confirms the details, and
   records the verification (method and note). Mark-paid needs verified details.
4. **Change:** any change makes a new version, resets to unverified and notifies admins again; no
   payment can be marked paid until it is verified again.
5. **Reveal:** the full number is shown to an MFA admin only with a reason (in words, no account
   numbers) and only while payout details are on; every reveal is in the activity log.
