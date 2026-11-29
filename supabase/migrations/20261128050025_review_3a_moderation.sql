-- Editor workspace Phase 3a (2/2): moderation and relay of review comments. Plan:
-- docs/EDITOR_WORKSPACE_ARCHITECTURE.md sections 3.5, 5 and 12 (approved 2026-11-28).
--
--   * Every client comment starts 'awaiting_admin'. An MFA admin moderates it:
--       awaiting_admin      -> approved_for_editor | rejected
--       approved_for_editor -> approved_for_editor (instruction edit, only while NOT attached)
--                            | rejected (only while not attached) | resolved (only while attached)
--       rejected | resolved -> reopened
--       reopened            -> approved_for_editor | rejected (only while not attached)
--     Approving writes the editor-facing editor_instruction. The first approval needs an explicit,
--     non-empty instruction (the app pre-fills the original so the admin confirms or edits it;
--     the database never copies the client's words silently). An instruction is accepted only
--     with the approve action.
--     The original body, time, version, session, link and reviewer label never change (guard).
--     'resolved' is only ever set by an admin, never when a new version is submitted.
--   * Relay is per revision ROUND, never per comment (owner decision 2, 2026-11-17): approved
--     comments are attached to a revision request that the existing submission review created.
--     Attaching touches only review_comments.revision_request_id: no round, charge, allowance,
--     payment or status change anywhere else.
--   * Attach rule: a comment may be attached only to a request whose submission_id (the reviewed
--     version that led to the request) is the comment's own submission_id, on the same project,
--     and only while the round has not been taken up: status 'requested' for a standalone attach
--     (never acknowledged, in progress, disputed or later, so a round never changes after the
--     editor starts on it). The one-step wrapper attaches to the round it has just created
--     ('requested', or 'disputed' for rejected / needs discussion). Once set, a
--     comment's revision_request_id never changes (no move between rounds); a reopened and
--     re-approved comment stays in its original round. Attach is idempotent and all-or-nothing.
--   * One-step review: public.admin_review_submission_with_comments is a NEW wrapper that calls
--     the unchanged private.review_submission and then the private attach logic in the same
--     transaction. public.admin_review_submission is not touched, so callers that pass no comments
--     behave byte for byte as before (pgTAP compares outcomes and audit rows).
--   * Editors read only through editor_list_feedback_items: attached items of requests on their own
--     ACTIVE assignment (confirmed or in progress; never a reassigned or ended one) on a project
--     whose editor stage is 'assigned', with status approved_for_editor or resolved; only the columns id,
--     request, version, position, instruction, status, round type and round status. Never the
--     original body, reviewer label, internal note, link, session, other editors' rows or client
--     data. The table keeps no grants and no policies.
--   * Lock order everywhere: project -> assignment -> submission -> revision request -> comments
--     (comments in id order). Moderation takes the project FOR SHARE then the comment FOR UPDATE;
--     attach takes the project and assignment FOR UPDATE (private.lock_assignment) first.
--   * Audit rows (activity_logs, entity 'project'): ids, action names and field names only, never
--     comment text, instructions or notes.
--   * Notification: a new client comment notifies active admins with review_comment_new (digest
--     email). An admin who still has an unread review_comment_new for the same project is not
--     notified again, so a burst of comments is one unread item per project (serialised per project
--     by a transaction advisory lock, so two concurrent comments cannot both notify).
--   * Constraint failures reachable from the functions are raised as ES409, never 23514.

-- ---------------------------------------------------------------------------
-- Columns
-- ---------------------------------------------------------------------------
alter table public.review_comments
  add column editor_instruction text check (char_length(editor_instruction) between 1 and 2000
    and btrim(editor_instruction) <> ''
    and editor_instruction !~ '[\u0001-\u0009\u000b-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]'),
  add column internal_note text check (char_length(internal_note) between 1 and 2000
    and btrim(internal_note) <> ''
    and internal_note !~ '[\u0001-\u0009\u000b-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]'),
  add column moderated_by uuid references public.profiles (id) on delete set null,
  add column moderated_at timestamptz,
  add column resolved_at timestamptz,
  add column resolved_by uuid references public.profiles (id) on delete set null,
  add column revision_request_id uuid references public.revision_requests (id) on delete restrict;

alter table public.review_comments drop constraint review_comments_status_check;
alter table public.review_comments
  add constraint review_comments_status_check check (status in
    ('awaiting_admin', 'approved_for_editor', 'rejected', 'resolved', 'reopened')),
  -- What an editor can see always has an instruction.
  add constraint review_comments_instruction_chk check (
    status not in ('approved_for_editor', 'resolved') or editor_instruction is not null),
  add constraint review_comments_resolved_chk check (
    (status = 'resolved') = (resolved_at is not null)
    and (status <> 'resolved' or revision_request_id is not null)),
  -- Only approved (or later resolved / reopened) comments are ever attached.
  add constraint review_comments_attached_chk check (
    revision_request_id is null or status in ('approved_for_editor', 'resolved', 'reopened')),
  add constraint review_comments_moderated_chk check (status = 'awaiting_admin' or moderated_at is not null);

comment on column public.review_comments.editor_instruction is
  'Editor-facing instruction written (or explicitly confirmed) by the admin on approval. Visible to the assigned editor once attached.';
comment on column public.review_comments.internal_note is 'Admin-only note (e.g. rejection reason). Never shown to editors or reviewers.';
comment on column public.review_comments.revision_request_id is
  'The revision round this approved comment was sent with. Set only by the attach logic; never changes once set.';

create index review_comments_revision_request_idx on public.review_comments (revision_request_id)
  where revision_request_id is not null;
create index review_comments_status_idx on public.review_comments (status, created_at desc);
create index review_comments_moderated_by_idx on public.review_comments (moderated_by);
create index review_comments_resolved_by_idx on public.review_comments (resolved_by);

-- ---------------------------------------------------------------------------
-- Guard (replaces the Phase 2a body). Insert checks unchanged. On update the original stays
-- immutable; only the moderation fields and status may change, along valid transitions; the
-- revision request is set once, to a request of the comment's own version.
-- ---------------------------------------------------------------------------
create function private.review_comment_transition_allowed(p_from text, p_to text)
returns boolean
language sql
immutable
security definer
set search_path = ''
as $$
  select coalesce(case
    when p_from = p_to then true
    when p_from = 'awaiting_admin' then p_to in ('approved_for_editor', 'rejected')
    when p_from = 'approved_for_editor' then p_to in ('rejected', 'resolved')
    when p_from = 'rejected' then p_to = 'reopened'
    when p_from = 'resolved' then p_to = 'reopened'
    when p_from = 'reopened' then p_to in ('approved_for_editor', 'rejected')
    else false
  end, false);
$$;

create or replace function private.review_comments_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if not exists (select 1 from public.review_sessions s
                   where s.id = new.session_id and s.submission_id = new.submission_id) then
      raise exception 'A comment must belong to the version of its review.' using errcode = 'ES409';
    end if;
    -- Belt and braces for the close race (review_add_comment also holds a FOR SHARE lock).
    if not exists (select 1 from public.review_sessions s where s.id = new.session_id and s.status = 'open') then
      raise exception 'This review is closed. Comments can no longer be added.' using errcode = 'ES409';
    end if;
    if new.link_id is not null and not exists (
      select 1 from public.review_links l where l.id = new.link_id and l.session_id = new.session_id) then
      raise exception 'A comment must come from a link of its review.' using errcode = 'ES409';
    end if;
    -- A new comment is always unmoderated and unattached.
    if new.status <> 'awaiting_admin' or new.revision_request_id is not null or new.editor_instruction is not null
       or new.internal_note is not null or new.moderated_at is not null or new.moderated_by is not null
       or new.resolved_at is not null or new.resolved_by is not null then
      raise exception 'A new comment starts unmoderated.' using errcode = 'ES409';
    end if;
    return new;
  end if;
  if new.id is distinct from old.id
     or new.session_id is distinct from old.session_id
     or new.submission_id is distinct from old.submission_id
     or new.link_id is distinct from old.link_id
     or new.position_ms is distinct from old.position_ms
     or new.fps_num is distinct from old.fps_num
     or new.fps_den is distinct from old.fps_den
     or new.body is distinct from old.body
     or new.author_kind is distinct from old.author_kind
     or new.reviewer_label is distinct from old.reviewer_label
     or new.annotation is distinct from old.annotation
     or new.created_at is distinct from old.created_at then
    raise exception 'The original comment cannot be changed.' using errcode = 'ES409';
  end if;
  if not private.review_comment_transition_allowed(old.status, new.status) then
    raise exception 'This comment cannot move from % to %.',
      replace(old.status, '_', ' '), replace(new.status, '_', ' ') using errcode = 'ES409';
  end if;
  -- The resolution changes only together with the status (resolve sets it, reopen clears it).
  if new.status = old.status
     and (new.resolved_at is distinct from old.resolved_at or new.resolved_by is distinct from old.resolved_by) then
    raise exception 'The resolution of a comment changes only when it is resolved or reopened.' using errcode = 'ES409';
  end if;
  if new.revision_request_id is distinct from old.revision_request_id then
    if old.revision_request_id is not null then
      raise exception 'A comment stays with the change request it was sent with.' using errcode = 'ES409';
    end if;
    -- Same project, the comment's own version, a round not yet taken up ('requested', or the
    -- 'disputed' round a rejected / needs discussion review has just created).
    if new.status <> 'approved_for_editor' or not exists (
      select 1 from public.revision_requests r
      join public.review_sessions s on s.id = new.session_id
      where r.id = new.revision_request_id
        and r.submission_id = new.submission_id
        and r.project_id = s.project_id
        and r.status in ('requested', 'disputed')) then
      raise exception 'Only approved comments on the version that led to a change request can be attached to it.'
        using errcode = 'ES409';
    end if;
  end if;
  -- Once relayed, the instruction the editor saw never changes.
  if old.revision_request_id is not null and new.editor_instruction is distinct from old.editor_instruction then
    raise exception 'This comment was already sent to the editor; its instruction can no longer change.'
      using errcode = 'ES409';
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Private helpers
-- ---------------------------------------------------------------------------

-- Instruction or note text: CRLF -> LF, trimmed, null when blank, at most 2,000 characters, no
-- control, zero-width or bidi-override characters (newlines allowed). ES422 with the field label.
create function private.review_clean_text(p_value text, p_label text)
returns text
language plpgsql
immutable
security definer
set search_path = ''
as $$
declare
  v text := nullif(btrim(replace(p_value, E'\r\n', E'\n'), E' \t\n'), '');
begin
  if v is null then
    return null;
  end if;
  if char_length(v) > 2000 then
    raise exception 'The % can be at most 2,000 characters.', p_label using errcode = 'ES422';
  end if;
  if v ~ '[\u0001-\u0009\u000b-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]' then
    raise exception 'The % contains characters that cannot be used (hidden or control characters).', p_label
      using errcode = 'ES422';
  end if;
  return v;
end;
$$;

-- Attaches approved comments to a revision request of their own version that the editor has not
-- taken up yet: status 'requested' (p_fresh = false, standalone attach), or the round the one-step
-- wrapper has just created in this transaction (p_fresh = true: 'requested' or 'disputed'). All or
-- nothing (any invalid id raises and the caller's transaction rolls back), idempotent (already
-- attached to this request = no change). Returns how many comments were newly attached. Touches
-- nothing but review_comments.revision_request_id.
create function private.attach_review_comments(p_admin uuid, p_revision_request_id uuid, p_comment_ids uuid[],
  p_fresh boolean)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ids uuid[];
  r public.revision_requests;
  v_archived timestamptz;
  v_found integer;
  v_bad text;
  n integer;
begin
  select coalesce(array_agg(distinct x), '{}') into v_ids from unnest(p_comment_ids) x where x is not null;
  if cardinality(v_ids) = 0 then
    raise exception 'Choose at least one approved comment.' using errcode = 'ES422';
  end if;
  if cardinality(v_ids) > 200 then
    raise exception 'Attach at most 200 comments at a time.' using errcode = 'ES422';
  end if;
  select * into r from public.revision_requests where id = p_revision_request_id;
  if r.id is null then
    raise exception 'Change request not found.' using errcode = 'ES422';
  end if;

  -- Lock order: project, assignment (lock_assignment), submission, request, comments.
  perform private.lock_assignment(r.assignment_id);
  select p.archived_at into v_archived from public.projects p where p.id = r.project_id;
  if v_archived is not null then
    raise exception 'This project is archived. Restore it first.' using errcode = 'ES409';
  end if;
  perform 1 from public.submissions s where s.id = r.submission_id for share;
  select * into r from public.revision_requests where id = p_revision_request_id for update;
  if not (r.status = 'requested' or (p_fresh and r.status = 'disputed')) then
    raise exception 'This round is already under way or closed, so it cannot change. Send these comments with a new change request.'
      using errcode = 'ES409';
  end if;

  perform 1 from public.review_comments c where c.id = any (v_ids) order by c.id for update;
  select count(*) into v_found from public.review_comments c where c.id = any (v_ids);
  if v_found <> cardinality(v_ids) then
    raise exception 'One or more comments were not found.' using errcode = 'ES422';
  end if;

  select case
      when s.project_id <> r.project_id then 'project'
      when c.submission_id <> r.submission_id then 'version'
      when c.revision_request_id is not null and c.revision_request_id <> r.id then 'other'
      when c.status <> 'approved_for_editor' and c.revision_request_id is distinct from r.id then 'status'
    end
  into v_bad
  from public.review_comments c
  join public.review_sessions s on s.id = c.session_id
  where c.id = any (v_ids)
    and (s.project_id <> r.project_id or c.submission_id <> r.submission_id
         or (c.revision_request_id is not null and c.revision_request_id <> r.id)
         or (c.status <> 'approved_for_editor' and c.revision_request_id is distinct from r.id))
  order by 1
  limit 1;
  if v_bad = 'project' then
    raise exception 'Only comments on this project can be attached.' using errcode = 'ES409';
  elsif v_bad = 'version' then
    raise exception 'Only comments on the version that led to this change request can be attached.'
      using errcode = 'ES409';
  elsif v_bad = 'other' then
    raise exception 'A comment was already sent with another change request.' using errcode = 'ES409';
  elsif v_bad = 'status' then
    raise exception 'Only approved comments can be sent to the editor.' using errcode = 'ES409';
  end if;

  begin
    update public.review_comments c
    set revision_request_id = r.id
    where c.id = any (v_ids) and c.revision_request_id is null;
    get diagnostics n = row_count;
  exception when check_violation or foreign_key_violation then
    raise exception 'These comments cannot be sent with this change request.' using errcode = 'ES409';
  end;

  if n > 0 then
    insert into public.activity_logs (actor_id, action, entity_type, entity_id, details)
    values (p_admin, 'review.comments_attached', 'project', r.project_id::text,
      jsonb_build_object('revision_request_id', r.id, 'submission_id', r.submission_id,
        'assignment_id', r.assignment_id, 'comment_ids', to_jsonb(v_ids), 'attached', n));
  end if;
  return n;
end;
$$;

-- ---------------------------------------------------------------------------
-- Admin functions (MFA admin)
-- ---------------------------------------------------------------------------

-- p_action: approve | reject | reopen | resolve | note (note only changes the internal note).
-- p_internal_note: null keeps the current note, blank clears it, text replaces it.
-- Returns the comment's status afterwards.
create function public.admin_moderate_review_comment(
  p_comment_id uuid,
  p_action text,
  p_editor_instruction text default null,
  p_internal_note text default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin uuid := private.require_admin();
  c public.review_comments%rowtype;
  v_project uuid;
  v_archived timestamptz;
  v_instruction text := private.review_clean_text(p_editor_instruction, 'instruction');
  v_note text := private.review_clean_text(p_internal_note, 'internal note');
  v_new_note text;
  v_new_instruction text;
  v_to text;
begin
  if p_action is null or p_action not in ('approve', 'reject', 'reopen', 'resolve', 'note') then
    raise exception 'Choose approve, reject, reopen, resolve or note.' using errcode = 'ES422';
  end if;
  if p_editor_instruction is not null and p_action <> 'approve' then
    raise exception 'An instruction for the editor is given only when approving.' using errcode = 'ES422';
  end if;
  select s.project_id into v_project
  from public.review_comments rc join public.review_sessions s on s.id = rc.session_id
  where rc.id = p_comment_id;
  if v_project is null then
    raise exception 'Comment not found.' using errcode = 'ES422';
  end if;
  -- Lock order: project, then the comment.
  select p.archived_at into v_archived from public.projects p where p.id = v_project for share;
  if v_archived is not null then
    raise exception 'This project is archived. Restore it first.' using errcode = 'ES409';
  end if;
  select * into c from public.review_comments rc where rc.id = p_comment_id for update;

  v_new_note := case when p_internal_note is null then c.internal_note else v_note end;
  v_new_instruction := c.editor_instruction;

  if p_action = 'approve' then
    if c.status not in ('awaiting_admin', 'reopened', 'approved_for_editor') then
      raise exception 'This comment cannot be approved now. Reopen it first.' using errcode = 'ES409';
    end if;
    if c.revision_request_id is not null then
      if v_instruction is not null and v_instruction is distinct from c.editor_instruction then
        raise exception 'This comment was already sent to the editor; its instruction can no longer change.'
          using errcode = 'ES409';
      end if;
      if c.status = 'approved_for_editor' then
        raise exception 'This comment is already approved and sent to the editor.' using errcode = 'ES409';
      end if;
    else
      -- The first approval needs an explicit instruction (never a silent copy of the original).
      v_new_instruction := coalesce(v_instruction, c.editor_instruction);
      if v_new_instruction is null then
        raise exception 'Write the instruction for the editor (confirm or edit the reviewer''s words).'
          using errcode = 'ES422';
      end if;
    end if;
    v_to := 'approved_for_editor';
  elsif p_action = 'reject' then
    if c.status not in ('awaiting_admin', 'reopened', 'approved_for_editor') then
      raise exception 'This comment cannot be rejected now.' using errcode = 'ES409';
    end if;
    if c.revision_request_id is not null then
      raise exception 'This comment was already sent to the editor. Resolve it instead.' using errcode = 'ES409';
    end if;
    if v_new_note is null then
      raise exception 'Give the reason for rejecting in the internal note.' using errcode = 'ES422';
    end if;
    v_to := 'rejected';
  elsif p_action = 'reopen' then
    if c.status not in ('rejected', 'resolved') then
      raise exception 'Only a rejected or resolved comment can be reopened.' using errcode = 'ES409';
    end if;
    v_to := 'reopened';
  elsif p_action = 'resolve' then
    if c.status <> 'approved_for_editor' then
      raise exception 'Only an approved comment can be resolved.' using errcode = 'ES409';
    end if;
    if c.revision_request_id is null then
      raise exception 'Send this comment with a change request before resolving it.' using errcode = 'ES409';
    end if;
    v_to := 'resolved';
  else
    if p_internal_note is null then
      raise exception 'Write the internal note to save.' using errcode = 'ES422';
    end if;
    v_to := c.status;
  end if;

  begin
    update public.review_comments rc
    set status = v_to,
        editor_instruction = v_new_instruction,
        internal_note = v_new_note,
        moderated_by = case when p_action = 'note' and c.status = 'awaiting_admin' then rc.moderated_by else v_admin end,
        moderated_at = case when p_action = 'note' and c.status = 'awaiting_admin' then rc.moderated_at else now() end,
        resolved_at = case when v_to = 'resolved' then now() when v_to = 'reopened' then null else rc.resolved_at end,
        resolved_by = case when v_to = 'resolved' then v_admin when v_to = 'reopened' then null else rc.resolved_by end
    where rc.id = c.id;
  exception when check_violation then
    raise exception 'This change to the comment is not allowed.' using errcode = 'ES409';
  end;

  insert into public.activity_logs (actor_id, action, entity_type, entity_id, details)
  values (v_admin, 'review.comment_moderated', 'project', v_project::text,
    jsonb_build_object('comment_id', c.id, 'session_id', c.session_id, 'submission_id', c.submission_id,
      'action', p_action, 'from', c.status, 'to', v_to,
      'fields', to_jsonb(array_remove(array[
        case when v_new_instruction is distinct from c.editor_instruction then 'editor_instruction' end,
        case when v_new_note is distinct from c.internal_note then 'internal_note' end], null))));
  return v_to;
end;
$$;

-- Attaches approved comments of the request's version to an open revision request. Returns the
-- number newly attached (0 when they were all attached already).
create function public.admin_attach_review_comments(p_revision_request_id uuid, p_comment_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin uuid := private.require_admin();
begin
  return private.attach_review_comments(v_admin, p_revision_request_id, p_comment_ids, false);
end;
$$;

-- The existing submission review (private.review_submission, unchanged) plus attaching approved
-- comments to the request it creates, in one transaction. Without comments it is exactly
-- public.admin_review_submission.
create function public.admin_review_submission_with_comments(
  p_submission_id uuid,
  p_outcome text,
  p_feedback text default null,
  p_revision_type text default null,
  p_reason text default null,
  p_comment_ids uuid[] default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin uuid := private.require_admin();
  v_has_comments boolean := exists (select 1 from unnest(p_comment_ids) x where x is not null);
  v_id uuid;
begin
  if v_has_comments and p_outcome = 'approved' then
    raise exception 'Approved comments are sent to the editor only with a change request.' using errcode = 'ES422';
  end if;
  v_id := private.review_submission(v_admin, p_submission_id, p_outcome, p_feedback, p_revision_type, p_reason);
  if v_has_comments and v_id is not null then
    perform private.attach_review_comments(v_admin, v_id, p_comment_ids, true);
  end if;
  return v_id;
end;
$$;

-- Review comments across projects for the moderation queue (and one project's Video review page).
-- p_status null = every status. Original text, reviewer label and internal note: admin only.
create function public.admin_list_review_queue(
  p_status text default null,
  p_project_id uuid default null,
  p_version integer default null)
returns table (
  id uuid,
  project_id uuid,
  project_title text,
  session_id uuid,
  submission_id uuid,
  version integer,
  position_ms integer,
  fps_num integer,
  fps_den integer,
  body text,
  reviewer_label text,
  status text,
  editor_instruction text,
  internal_note text,
  revision_request_id uuid,
  created_at timestamptz,
  moderated_at timestamptz,
  resolved_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  perform private.require_admin();
  if p_status is not null
     and p_status not in ('awaiting_admin', 'approved_for_editor', 'rejected', 'resolved', 'reopened') then
    raise exception 'Choose a comment status.' using errcode = 'ES422';
  end if;
  return query
  select c.id, s.project_id, p.title, c.session_id, c.submission_id, sub.version, c.position_ms, c.fps_num,
    c.fps_den, c.body, c.reviewer_label, c.status, c.editor_instruction, c.internal_note, c.revision_request_id,
    c.created_at, c.moderated_at, c.resolved_at
  from public.review_comments c
  join public.review_sessions s on s.id = c.session_id
  join public.projects p on p.id = s.project_id
  join public.submissions sub on sub.id = c.submission_id
  where (p_status is null or c.status = p_status)
    and (p_project_id is null or s.project_id = p_project_id)
    and (p_version is null or sub.version = p_version)
  order by c.created_at desc, c.id
  limit 1000;
end;
$$;

-- How many comments have a status (default: awaiting moderation), across projects. Count only,
-- for the dashboard card (no comment text leaves the database). MFA admin only.
create function public.admin_count_review_queue(p_status text default 'awaiting_admin')
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  if p_status is null
     or p_status not in ('awaiting_admin', 'approved_for_editor', 'rejected', 'resolved', 'reopened') then
    raise exception 'Choose a comment status.' using errcode = 'ES422';
  end if;
  return (select count(*)::integer from public.review_comments c where c.status = p_status);
end;
$$;

-- ---------------------------------------------------------------------------
-- Editor read: attached, released items of the caller's own assignment on a project
-- ---------------------------------------------------------------------------
create function public.editor_list_feedback_items(p_project_id uuid)
returns table (
  id uuid,
  revision_request_id uuid,
  version integer,
  position_ms integer,
  editor_instruction text,
  status text,
  round_type text,
  round_status text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_uid uuid := private.require_active_editor();
begin
  -- Only the editor currently working on the project: an own confirmed or started assignment on
  -- a project whose editor stage is 'assigned' (never after a reassignment, cancellation or archive).
  if p_project_id is null
     or not exists (select 1 from public.assignments a where a.project_id = p_project_id and a.editor_id = v_uid
                    and a.status in ('confirmed', 'in_progress'))
     or private.editor_project_stage(p_project_id) <> 'assigned' then
    raise exception 'You do not have access to this project.' using errcode = 'ES403';
  end if;
  return query
  select c.id, r.id, sub.version, c.position_ms, c.editor_instruction, c.status, r.type::text, r.status::text
  from public.review_comments c
  join public.revision_requests r on r.id = c.revision_request_id
  join public.assignments a on a.id = r.assignment_id
  join public.submissions sub on sub.id = c.submission_id
  where r.project_id = p_project_id
    and a.editor_id = v_uid
    and a.status in ('confirmed', 'in_progress')
    and c.status in ('approved_for_editor', 'resolved')
  order by r.created_at desc, sub.version, c.position_ms, c.created_at, c.id
  limit 2000;
end;
$$;

-- ---------------------------------------------------------------------------
-- Notification: a new client comment -> active admins (digest email), at most one unread per
-- admin and project. A separate trigger on activity_logs, so notify_from_activity is unchanged.
-- ---------------------------------------------------------------------------
create function private.notify_review_comment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_project uuid;
  v_version integer;
  v_recipients uuid[];
begin
  -- A notification failure must never roll back the reviewer's comment.
  begin
    v_project := new.entity_id::uuid;
    -- Serialise per project so two concurrent comments cannot both pass the unread check.
    perform pg_advisory_xact_lock(hashtextextended('review_comment_new:' || v_project::text, 0));
    select sub.version into v_version from public.submissions sub
    where sub.id = (new.details ->> 'submission_id')::uuid;
    select coalesce(array_agg(a), '{}') into v_recipients
    from unnest(private.active_admin_ids()) a
    where not exists (select 1 from public.notifications n
                      where n.recipient_id = a and n.kind = 'review_comment_new'
                        and n.entity_id = v_project and n.read_at is null);
    perform private.notify(v_recipients, 'review_comment_new', 'project', v_project,
      'New review comment',
      format('A reviewer commented on version %s of "%s".', coalesce(v_version::text, '?'),
        private.project_title(v_project)));
  exception when others then
    raise warning 'review comment notification skipped for activity % (%)', new.id, sqlstate;
  end;
  return null;
end;
$$;

create trigger activity_logs_notify_review_comment
  after insert on public.activity_logs
  for each row
  when (new.action = 'review.comment_added')
  execute function private.notify_review_comment();

-- Email worker: review_comment_new goes in the admin daily summary (digest).
create or replace function private.email_is_digest(p_kind public.notification_kind)
returns boolean
language sql
immutable
security definer
set search_path = ''
as $$
  select case p_kind::text
    when 'inquiry_new' then true
    when 'application_new' then true
    when 'applicant_response' then true
    when 'counteroffer' then true
    when 'submission' then true
    when 'asset_inaccessible' then true
    when 'project_auto_held' then true
    when 'late_balance_payable' then true
    when 'adjustment_answered' then true
    when 'payout_details_changed' then true
    when 'interest_registered' then true
    when 'review_comment_new' then true
    when 'application_decision' then false
    when 'application_request' then false
    when 'invitation' then false
    when 'assignment_confirmed' then false
    when 'revision_requested' then false
    when 'payment_paid' then false
    when 'adjustment_offered' then false
    when 'opportunity_selected' then false
    when 'opportunity_not_selected' then false
  end;
$$;

-- ---------------------------------------------------------------------------
-- Function privileges (guardrails 000 and 046)
-- ---------------------------------------------------------------------------
revoke all on function
  private.review_comment_transition_allowed(text, text), private.review_clean_text(text, text),
  private.attach_review_comments(uuid, uuid, uuid[], boolean), private.notify_review_comment(),
  private.review_comments_guard(), private.email_is_digest(public.notification_kind)
from public, anon, authenticated, service_role;

revoke all on function
  public.admin_moderate_review_comment(uuid, text, text, text),
  public.admin_attach_review_comments(uuid, uuid[]),
  public.admin_review_submission_with_comments(uuid, text, text, text, text, uuid[]),
  public.admin_list_review_queue(text, uuid, integer),
  public.admin_count_review_queue(text),
  public.editor_list_feedback_items(uuid)
from public, anon, authenticated;
grant execute on function
  public.admin_moderate_review_comment(uuid, text, text, text),
  public.admin_attach_review_comments(uuid, uuid[]),
  public.admin_review_submission_with_comments(uuid, text, text, text, text, uuid[]),
  public.admin_list_review_queue(text, uuid, integer),
  public.admin_count_review_queue(text),
  public.editor_list_feedback_items(uuid)
to anon, authenticated;
