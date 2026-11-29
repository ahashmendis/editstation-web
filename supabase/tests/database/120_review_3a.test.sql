-- Editor workspace Phase 3a: moderation of review comments and relay to the editor through the
-- existing revision round. As anon, pending applicant, editor A, editor B, a client user, admin with
-- and without MFA, and a review-link visitor. Covers transitions, attach (idempotent, all or
-- nothing, same project and version only), guard immutability, the editor read (never the original
-- text, reviewer label, internal note, unapproved or rejected items, or another editor's items),
-- the one-step review wrapper behaving exactly like admin_review_submission without comments,
-- no round/charge/allowance/payment side effects, and the review_comment_new notification.
begin;

create extension if not exists pgtap with schema extensions;

select plan(146);

-- ---------------------------------------------------------------------------
-- Helpers (same shapes as 119)
-- ---------------------------------------------------------------------------
create function pg_temp.verify_deposit(p_project uuid) returns void language plpgsql as $$
declare
  v uuid;
begin
  perform public.admin_update_project(p_project, '{"client_price": 20000}');
  perform public.admin_create_client_milestones(p_project, '{100}');
  select id into v from public.client_milestones where project_id = p_project and kind = 'deposit' and voided_at is null;
  perform public.admin_record_client_payment(v, 'TEST-DEPOSIT');
  perform public.admin_verify_client_payment(v);
end;
$$;

create function pg_temp.as_user(p_uid uuid, p_aal text default 'aal1')
returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', p_aal)::text, true);
  perform set_config('role', 'authenticated', true);
end;
$$;

create function pg_temp.as_anon()
returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('role', 'anon', true);
end;
$$;

create function pg_temp.as_admin()
returns void language sql as $$ select pg_temp.as_user('a4000000-0000-0000-0000-00000000000a', 'aal2') $$;

create function pg_temp.started(p_title text, p_editor uuid)
returns uuid language plpgsql as $$
declare
  v_project uuid;
  v_id uuid;
begin
  perform pg_temp.as_admin();
  v_project := public.admin_create_project(jsonb_build_object('title', p_title, 'brief_type', 'fully_instructed',
    'deadline', '2099-12-31', 'brief', jsonb_build_object('instructions', 'Cut it'),
    'deliverables', jsonb_build_array(jsonb_build_object('name', 'Main'))));
  perform public.admin_set_project_status(v_project, 'open');
  perform public.admin_agree_terms(v_project, 1);
  perform pg_temp.verify_deposit(v_project);
  v_id := public.admin_make_offer(v_project, p_editor, 10000, 'LKR');
  perform pg_temp.as_user(p_editor);
  perform public.editor_respond_offer(v_id, 'accept');
  perform pg_temp.as_admin();
  perform public.admin_confirm_assignment(v_id);
  perform pg_temp.as_user(p_editor);
  perform public.editor_confirm_brief(v_id, 1, '2099-12-31', 10000, 'LKR');
  perform public.editor_start_work(v_id);
  reset role;
  return v_id;
end;
$$;

create function pg_temp.err_as(p_uid uuid, p_aal text, p_sql text)
returns text language plpgsql as $$
declare
  v text;
begin
  begin
    if p_uid is null then perform pg_temp.as_anon(); else perform pg_temp.as_user(p_uid, p_aal); end if;
    execute p_sql;
    raise exception 'rollback' using errcode = 'EST00';
  exception when others then
    v := case when sqlstate = 'EST00' then 'ok' else sqlstate || ' ' || sqlerrm end;
  end;
  reset role;
  return v;
end;
$$;

create function pg_temp.state_as(p_uid uuid, p_aal text, p_sql text)
returns text language sql as $$ select split_part(pg_temp.err_as(p_uid, p_aal, p_sql), ' ', 1) $$;

create function pg_temp.value_as(p_uid uuid, p_aal text, p_sql text)
returns text language plpgsql as $$
declare
  v text;
begin
  begin
    if p_uid is null then perform pg_temp.as_anon(); else perform pg_temp.as_user(p_uid, p_aal); end if;
    execute p_sql into v;
  exception when others then
    v := 'ERR ' || sqlstate;
  end;
  reset role;
  return v;
end;
$$;

create function pg_temp.visible_as(p_uid uuid, p_aal text, p_sql text)
returns bigint language plpgsql as $$
declare
  v bigint;
begin
  begin
    if p_uid is null then perform pg_temp.as_anon(); else perform pg_temp.as_user(p_uid, p_aal); end if;
    execute 'with q as (' || p_sql || ') select count(*) from q' into v;
  exception when others then
    v := -1;
  end;
  reset role;
  return v;
end;
$$;

create temp table ids (kind text primary key, id uuid not null);
create temp table tok (kind text primary key, token text not null);
grant select, insert on ids, tok to anon, authenticated;
create function pg_temp.i(p_kind text) returns uuid language sql as $$ select id from ids where kind = p_kind $$;
create function pg_temp.t(p_kind text) returns text language sql as $$ select token from tok where kind = p_kind $$;
grant execute on function pg_temp.i(text), pg_temp.t(text) to anon, authenticated;

-- Adds a comment through a link as an anonymous visitor and records its id.
create function pg_temp.comment(p_kind text, p_token text, p_ms int, p_body text, p_label text default null)
returns void language plpgsql as $$
begin
  perform pg_temp.as_anon();
  insert into ids select p_kind, (public.review_add_comment(pg_temp.t(p_token), p_ms, p_body, p_label) ->> 'id')::uuid;
  reset role;
end;
$$;

-- Audit rows after a marker for a project's rows, ids (uuids) removed, as comparable text.
create function pg_temp.audit_shape(p_after bigint, p_project uuid, p_submission uuid)
returns text[] language sql as $$
  select coalesce(array_agg(l.action || ' ' || l.entity_type || ' ' || coalesce((
      select jsonb_object_agg(e.k, e.v) from jsonb_each(l.details) e(k, v)
      where not (e.v #>> '{}' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')), '{}'::jsonb)::text
    order by l.id), '{}')
  from public.activity_logs l
  where l.id > p_after
    and (l.entity_id in (p_project::text, p_submission::text)
         or l.details ->> 'project_id' = p_project::text
         or l.entity_id in (select r.id::text from public.revision_requests r where r.project_id = p_project));
$$;

-- Facts that must never move when comments are attached.
create function pg_temp.money_facts(p_project uuid)
returns text language sql as $$
  select concat_ws('|',
    (select count(*) from public.revision_requests where project_id = p_project),
    (select string_agg(type || ':' || coalesce(round_number::text, '-') || ':' || beyond_allowance || ':' || status, ',' order by created_at)
       from public.revision_requests where project_id = p_project),
    (select count(*) from public.payments pay join public.assignments a on a.id = pay.assignment_id where a.project_id = p_project),
    (select string_agg(pay.status::text, ',' order by pay.status::text) from public.payments pay join public.assignments a on a.id = pay.assignment_id where a.project_id = p_project),
    (select count(*) from public.client_milestones where project_id = p_project),
    (select count(*) from public.compensation_adjustments ca join public.assignments a on a.id = ca.assignment_id where a.project_id = p_project),
    (select count(*) from public.scope_change_quotes q where q.project_id = p_project),
    (select revision_allowance || ':' || status from public.projects where id = p_project));
$$;

-- People: admin ...0a, editor A ...01, editor B ...02, applicant ...03, client user ...11.
insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data, email_confirmed_at, encrypted_password) values
  ('a4000000-0000-0000-0000-00000000000a', 'r3a-admin@test.local', '{}', '{}', now(), 'x'),
  ('a4000000-0000-0000-0000-000000000001', 'r3a-editor-a@test.local', '{}', '{}', now(), 'x'),
  ('a4000000-0000-0000-0000-000000000002', 'r3a-editor-b@test.local', '{}', '{}', now(), 'x'),
  ('a4000000-0000-0000-0000-000000000003', 'r3a-applicant@test.local', '{}', '{}', now(), 'x'),
  ('a4000000-0000-0000-0000-000000000011', 'r3a-client@test.local', '{}', '{"client_invite": true}', now(), 'x');
select private.grant_admin_by_email('r3a-admin@test.local', 'test');
update public.editor_profiles set access_status = 'active'
where user_id in ('a4000000-0000-0000-0000-000000000001', 'a4000000-0000-0000-0000-000000000002');
insert into public.editor_applications (editor_id) values ('a4000000-0000-0000-0000-000000000003');
insert into public.clients (id, name, email) values
  ('a5000000-0000-0000-0000-000000000001', 'Moderation Client', 'r3a-client-rec@example.com');
insert into public.client_users (user_id, client_id) values
  ('a4000000-0000-0000-0000-000000000011', 'a5000000-0000-0000-0000-000000000001');

-- Projects P (editor A) and Q (editor B), each with version 1 waiting for review.
insert into ids select 'asg_p', pg_temp.started('Moderation P film', 'a4000000-0000-0000-0000-000000000001');
insert into ids select 'asg_q', pg_temp.started('Moderation Q film', 'a4000000-0000-0000-0000-000000000002');
insert into ids select 'p', project_id from public.assignments where id = pg_temp.i('asg_p');
insert into ids select 'q', project_id from public.assignments where id = pg_temp.i('asg_q');
select pg_temp.as_user('a4000000-0000-0000-0000-000000000001');
insert into ids select 'p1', public.editor_submit_work(pg_temp.i('asg_p'), 'https://drive.example/p1');
select pg_temp.as_user('a4000000-0000-0000-0000-000000000002');
insert into ids select 'q1', public.editor_submit_work(pg_temp.i('asg_q'), 'https://drive.example/q1');
select pg_temp.as_admin();
insert into ids select 's_p1', public.admin_create_review_session(pg_temp.i('p1'), 'direct', 'https://videos.example/p1.mp4');
insert into ids select 's_q1', public.admin_create_review_session(pg_temp.i('q1'), 'direct', 'https://videos.example/q1.mp4');
insert into tok select 'p', public.admin_create_review_link(pg_temp.i('s_p1')) ->> 'token';
insert into tok select 'q', public.admin_create_review_link(pg_temp.i('s_q1')) ->> 'token';
reset role;

select pg_temp.comment('c1', 'p', 1000, 'ORIGINAL-C1 the logo flashes too early', 'Client Person');
select pg_temp.comment('c2', 'p', 2000, 'Music is too loud here');
select pg_temp.comment('c3', 'p', 3000, 'ORIGINAL-C3 change the whole concept');
select pg_temp.comment('c4', 'p', 4000, 'ORIGINAL-C4 still waiting');
select pg_temp.comment('c5', 'p', 5000, 'Colour looks flat');
select pg_temp.comment('qc1', 'q', 1000, 'ORIGINAL-QC1 for project Q');
select pg_temp.comment('c10', 'p', 7000, 'Extra version 1 point');

-- ---------------------------------------------------------------------------
-- Schema, privileges, notification kind
-- ---------------------------------------------------------------------------
select ok(exists (select 1 from pg_enum e join pg_type t on t.oid = e.enumtypid
  where t.typname = 'notification_kind' and e.enumlabel = 'review_comment_new'), 'notification kind review_comment_new exists');
select is(private.email_is_digest('review_comment_new'), true, 'review_comment_new is a digest (daily summary) email kind');
select is_empty($$ select k from unnest(enum_range(null::public.notification_kind)) k where private.email_is_digest(k) is null $$,
  'every notification kind still has a digest mapping');
select ok((select bool_and(has_function_privilege('anon', f::regprocedure, 'execute')
                           and has_function_privilege('authenticated', f::regprocedure, 'execute'))
  from unnest(array['public.admin_moderate_review_comment(uuid, text, text, text)',
    'public.admin_attach_review_comments(uuid, uuid[])',
    'public.admin_review_submission_with_comments(uuid, text, text, text, text, uuid[])',
    'public.admin_list_review_queue(text, uuid, integer)', 'public.admin_count_review_queue(text)',
    'public.editor_list_feedback_items(uuid)']) f),
  'the six Phase 3a public functions are executable by anon and authenticated (authorise in the body)');
select ok((select bool_and(not has_function_privilege(r, f::regprocedure, 'execute'))
  from unnest(array['private.attach_review_comments(uuid, uuid, uuid[], boolean)', 'private.review_clean_text(text, text)',
    'private.review_comment_transition_allowed(text, text)', 'private.notify_review_comment()']) f,
       unnest(array['anon', 'authenticated', 'service_role']) r),
  'Phase 3a private helpers are executable by no API role');
select is(pg_get_function_result('public.editor_list_feedback_items(uuid)'::regprocedure),
  'TABLE(id uuid, revision_request_id uuid, version integer, position_ms integer, editor_instruction text, status text, round_type text, round_status text)',
  'editor_list_feedback_items returns exactly the released columns (no body, label, note, link or session)');
select ok(pg_get_functiondef('private.notify_review_comment()'::regprocedure) ~ 'pg_advisory_xact_lock',
  'the one-unread notification check is serialised per project by an advisory lock');
select is((select array_agg(f || '>' || t order by f collate "C", t collate "C")
    from unnest(array['awaiting_admin', 'approved_for_editor', 'rejected', 'resolved', 'reopened']) f,
         unnest(array['awaiting_admin', 'approved_for_editor', 'rejected', 'resolved', 'reopened']) t
    where f <> t and private.review_comment_transition_allowed(f, t)),
  array['approved_for_editor>rejected', 'approved_for_editor>resolved', 'awaiting_admin>approved_for_editor',
    'awaiting_admin>rejected', 'rejected>reopened', 'reopened>approved_for_editor', 'reopened>rejected', 'resolved>reopened'],
  'transition matrix: exactly these status changes are allowed');
select ok((select bool_and(private.review_comment_transition_allowed(x, x))
    from unnest(array['awaiting_admin', 'approved_for_editor', 'rejected', 'resolved', 'reopened']) x)
  and not private.review_comment_transition_allowed('awaiting_admin', 'bogus')
  and not private.review_comment_transition_allowed(null, 'rejected'),
  'transition matrix: same status allowed; unknown or null statuses refused');
select is_empty($$ select t || ' ' || r || ' ' || p from unnest(array['public.review_comments']) t,
    unnest(array['anon', 'authenticated']) r, unnest(array['select', 'insert', 'update', 'delete']) p
  where has_table_privilege(r, t, p) $$, 'review_comments still has no grants to API roles');
select is((select count(*)::int from public.review_comments where id in (pg_temp.i('c1'), pg_temp.i('c2'), pg_temp.i('c3'),
  pg_temp.i('c4'), pg_temp.i('c5'), pg_temp.i('qc1')) and status = 'awaiting_admin' and editor_instruction is null
  and revision_request_id is null), 6, 'new client comments start awaiting_admin, with no instruction and unattached');

-- ---------------------------------------------------------------------------
-- Notifications: one unread per admin and project; editors get none
-- ---------------------------------------------------------------------------
select is((select count(*)::int from public.notifications where kind = 'review_comment_new'
  and recipient_id = 'a4000000-0000-0000-0000-00000000000a' and entity_id = pg_temp.i('p')), 1,
  'five comments on P give the admin one unread review_comment_new');
select is((select count(*)::int from public.notifications where kind = 'review_comment_new'
  and recipient_id = 'a4000000-0000-0000-0000-00000000000a' and entity_id = pg_temp.i('q')), 1,
  'a comment on Q gives its own notification');
select is((select count(*)::int from public.notifications where kind = 'review_comment_new'
  and recipient_id not in (select user_id from public.admin_users where revoked_at is null)), 0,
  'only admins receive review_comment_new');
select ok((select bool_and(o.digest) from private.notification_outbox o join public.notifications n on n.id = o.notification_id
  where n.kind = 'review_comment_new'), 'review_comment_new outbox rows are queued as digest');
select ok((select bool_and(n.body !~ 'ORIGINAL|Client Person' and n.title !~ 'ORIGINAL') from public.notifications n
  where n.kind = 'review_comment_new'), 'the notification never contains the comment text or reviewer name');
update public.notifications set read_at = now() where kind = 'review_comment_new' and entity_id = pg_temp.i('p');
select pg_temp.comment('c6', 'p', 6000, 'After read');
select is((select count(*)::int from public.notifications where kind = 'review_comment_new'
  and recipient_id = 'a4000000-0000-0000-0000-00000000000a' and entity_id = pg_temp.i('p')), 2,
  'after the admin read it, a new comment notifies again');

-- ---------------------------------------------------------------------------
-- Authorisation matrix
-- ---------------------------------------------------------------------------
create function pg_temp.admin_states(p_uid uuid, p_aal text) returns text[] language sql as $$
  select array[
    pg_temp.state_as(p_uid, p_aal, format($f$ select public.admin_moderate_review_comment(%L, 'approve') $f$, pg_temp.i('c1'))),
    pg_temp.state_as(p_uid, p_aal, format('select public.admin_attach_review_comments(%L, array[%L]::uuid[])', gen_random_uuid(), pg_temp.i('c1'))),
    pg_temp.state_as(p_uid, p_aal, format($f$ select public.admin_review_submission_with_comments(%L, 'approved') $f$, pg_temp.i('p1'))),
    pg_temp.state_as(p_uid, p_aal, 'select * from public.admin_list_review_queue()'),
    pg_temp.state_as(p_uid, p_aal, 'select public.admin_count_review_queue()')]
$$;
select is(pg_temp.admin_states(null, null), array['ES401', 'ES401', 'ES401', 'ES401', 'ES401'],
  'anon (and so a review-link visitor): every 3a admin function is ES401');
select is(pg_temp.admin_states('a4000000-0000-0000-0000-000000000003', 'aal1'), array['ES403', 'ES403', 'ES403', 'ES403', 'ES403'],
  'pending applicant: ES403');
select is(pg_temp.admin_states('a4000000-0000-0000-0000-000000000001', 'aal1'), array['ES403', 'ES403', 'ES403', 'ES403', 'ES403'],
  'editor A: ES403');
select is(pg_temp.admin_states('a4000000-0000-0000-0000-000000000002', 'aal1'), array['ES403', 'ES403', 'ES403', 'ES403', 'ES403'],
  'editor B: ES403');
select is(pg_temp.admin_states('a4000000-0000-0000-0000-000000000011', 'aal1'), array['ES403', 'ES403', 'ES403', 'ES403', 'ES403'],
  'client user: ES403');
select is(pg_temp.admin_states('a4000000-0000-0000-0000-00000000000a', 'aal1'), array['ES403', 'ES403', 'ES403', 'ES403', 'ES403'],
  'admin without MFA: ES403');

create function pg_temp.feed_sql(p_project text) returns text language sql as $$
  select format('select * from public.editor_list_feedback_items(%L)', pg_temp.i(p_project)) $$;
select is(array[
    pg_temp.state_as(null, null, pg_temp.feed_sql('p')),
    pg_temp.state_as('a4000000-0000-0000-0000-000000000003', 'aal1', pg_temp.feed_sql('p')),
    pg_temp.state_as('a4000000-0000-0000-0000-000000000011', 'aal1', pg_temp.feed_sql('p')),
    pg_temp.state_as('a4000000-0000-0000-0000-00000000000a', 'aal2', pg_temp.feed_sql('p')),
    pg_temp.state_as('a4000000-0000-0000-0000-000000000002', 'aal1', pg_temp.feed_sql('p')),
    pg_temp.state_as('a4000000-0000-0000-0000-000000000001', 'aal1', pg_temp.feed_sql('q')),
    pg_temp.state_as('a4000000-0000-0000-0000-000000000001', 'aal1', 'select * from public.editor_list_feedback_items(null)')],
  array['ES401', 'ES403', 'ES403', 'ES403', 'ES403', 'ES403', 'ES403'],
  'editor feedback read: anon ES401; applicant, client user, admin, editor B on P and editor A on Q are ES403');
select is(pg_temp.err_as('a4000000-0000-0000-0000-000000000001', 'aal1', pg_temp.feed_sql('p')), 'ok',
  'editor A can read the feedback items of their own project');

-- ---------------------------------------------------------------------------
-- Moderation
-- ---------------------------------------------------------------------------
create function pg_temp.moderate(p_kind text, p_action text, p_instruction text default null, p_note text default null)
returns text language sql as $$
  select pg_temp.value_as('a4000000-0000-0000-0000-00000000000a', 'aal2',
    format('select public.admin_moderate_review_comment(%L, %L, %L, %L)', pg_temp.i(p_kind), p_action, p_instruction, p_note)) $$;
create function pg_temp.moderate_err(p_kind text, p_action text, p_instruction text default null, p_note text default null)
returns text language sql as $$
  select pg_temp.err_as('a4000000-0000-0000-0000-00000000000a', 'aal2',
    format('select public.admin_moderate_review_comment(%L, %L, %L, %L)', pg_temp.i(p_kind), p_action, p_instruction, p_note)) $$;

select is(split_part(pg_temp.moderate_err('c1', 'publish'), ' ', 1), 'ES422', 'an unknown action is ES422');
select is(pg_temp.state_as('a4000000-0000-0000-0000-00000000000a', 'aal2',
  format($f$ select public.admin_moderate_review_comment(%L, 'approve') $f$, gen_random_uuid())), 'ES422', 'an unknown comment is ES422');
select is(split_part(pg_temp.moderate_err('c1', 'approve', repeat('x', 2001)), ' ', 1), 'ES422', 'an instruction over 2,000 characters is ES422');
select is(split_part(pg_temp.moderate_err('c1', 'approve', E'bad\u200bword'), ' ', 1), 'ES422', 'hidden characters in an instruction are ES422');
select is(split_part(pg_temp.moderate_err('c1', 'resolve'), ' ', 1), 'ES409', 'an unattached, unapproved comment cannot be resolved');
select is(split_part(pg_temp.moderate_err('c4', 'reopen'), ' ', 1), 'ES409', 'an awaiting comment cannot be reopened');

select is(pg_temp.moderate('c1', 'approve', E'  Trim two frames at the logo cut\r\nKeep the music  '), 'approved_for_editor',
  'approve with an edited instruction');
select is((select editor_instruction || '|' || body || '|' || reviewer_label || '|' || (moderated_by = 'a4000000-0000-0000-0000-00000000000a')
  from public.review_comments where id = pg_temp.i('c1')),
  E'Trim two frames at the logo cut\nKeep the music|ORIGINAL-C1 the logo flashes too early|Client Person|true',
  'the instruction is trimmed with LF newlines; the original text and reviewer label are unchanged');
select is(split_part(pg_temp.moderate_err('c2', 'approve'), ' ', 1), 'ES422',
  'a first approval without an instruction is refused (no silent copy of the original)');
select is(split_part(pg_temp.moderate_err('c2', 'approve', '   '), ' ', 1), 'ES422', 'a blank instruction is refused too');
select is(pg_temp.moderate('c2', 'approve', 'Music is too loud here'), 'approved_for_editor',
  'approve with the original words explicitly confirmed');
select is((select editor_instruction from public.review_comments where id = pg_temp.i('c2')), 'Music is too loud here',
  'the confirmed words are stored as the instruction');
select is(array[
    split_part(pg_temp.moderate_err('c4', 'reject', 'x', 'Reason'), ' ', 1),
    split_part(pg_temp.moderate_err('c4', 'note', 'x', 'Note'), ' ', 1),
    split_part(pg_temp.moderate_err('c3', 'reopen', 'x'), ' ', 1),
    split_part(pg_temp.moderate_err('c1', 'resolve', 'x'), ' ', 1)],
  array['ES422', 'ES422', 'ES422', 'ES422'], 'an instruction with any action other than approve is ES422');
select is(pg_temp.moderate('c2', 'approve', 'Lower the music under the voice by 3 dB'), 'approved_for_editor',
  'an approved comment that is not sent yet can get a new instruction');
select is(split_part(pg_temp.moderate_err('c3', 'reject'), ' ', 1), 'ES422', 'rejecting needs an internal reason');
select is(pg_temp.moderate('c3', 'reject', null, 'Out of scope: SECRET-NOTE concept change'), 'rejected', 'reject with a reason');
select is(pg_temp.moderate('c4', 'note', null, 'SECRET-NOTE ask the client'), 'awaiting_admin',
  'a note alone keeps the comment awaiting moderation');
select is((select internal_note || '|' || (moderated_at is null) from public.review_comments where id = pg_temp.i('c4')),
  'SECRET-NOTE ask the client|true', 'the note is saved without marking the comment moderated');
select is(pg_temp.moderate('c5', 'approve', 'Warm up the grade'), 'approved_for_editor', 'approve c5 (kept unattached)');
select is(pg_temp.moderate('c6', 'approve', 'Check the read state'), 'approved_for_editor', 'approve c6');
select is(pg_temp.moderate('c10', 'approve', 'Extra version 1 point'), 'approved_for_editor', 'approve c10 (kept unattached)');
select is(pg_temp.moderate('c6', 'reject', null, 'Duplicate'), 'rejected', 'an approved comment not sent yet can be rejected');
select is(pg_temp.moderate('c6', 'reopen'), 'reopened', 'a rejected comment can be reopened');
select is(pg_temp.moderate('c6', 'reject', null, ''), 'ERR ES422', 'a blank note clears it, and then rejecting needs a reason again');
select is(pg_temp.moderate('c6', 'reject'), 'rejected', 'rejecting again keeps the earlier reason when no note is given');
select is(pg_temp.moderate('qc1', 'approve', 'Q instruction'), 'approved_for_editor', 'approve the Q comment');

select ok((select bool_and(l.details::text !~ '(ORIGINAL|Trim two|SECRET|Lower the music|Client Person)')
  from public.activity_logs l where l.action like 'review.%'), 'review audit rows never hold comment text, instructions, notes or names');
select is((select details -> 'fields' from public.activity_logs where action = 'review.comment_moderated'
  and details ->> 'comment_id' = pg_temp.i('c1')::text order by id limit 1), '["editor_instruction"]'::jsonb,
  'the moderation audit names the changed field only');

-- The reviewer still sees only the original fields of their own comments.
select is((select array_agg(distinct k order by k) from jsonb_array_elements(pg_temp.value_as(null, null,
    format('select public.review_get(%L)', pg_temp.t('p')))::jsonb -> 'comments') c, jsonb_object_keys(c) k),
  array['body', 'created_at', 'id', 'position_ms', 'reviewer_label'],
  'review-link visitor: comments keep the 2a key set (no status, instruction or note)');

-- ---------------------------------------------------------------------------
-- The wrapper without comments behaves exactly like admin_review_submission
-- ---------------------------------------------------------------------------
insert into ids select 'asg_r1', pg_temp.started('Moderation R1 film', 'a4000000-0000-0000-0000-000000000001');
insert into ids select 'asg_r2', pg_temp.started('Moderation R2 film', 'a4000000-0000-0000-0000-000000000001');
insert into ids select 'asg_r3', pg_temp.started('Moderation R3 film', 'a4000000-0000-0000-0000-000000000001');
insert into ids select 'asg_r4', pg_temp.started('Moderation R4 film', 'a4000000-0000-0000-0000-000000000001');
insert into ids select 'asg_r5', pg_temp.started('Moderation R5 film', 'a4000000-0000-0000-0000-000000000001');
insert into ids select 'r' || n, project_id from public.assignments a, generate_series(1, 5) n where a.id = pg_temp.i('asg_r' || n);
select pg_temp.as_user('a4000000-0000-0000-0000-000000000001');
insert into ids select 'r' || n || 's', public.editor_submit_work(pg_temp.i('asg_r' || n), 'https://drive.example/r' || n)
from generate_series(1, 5) n;
reset role;

create temp table marks (kind text primary key, at bigint not null, result text);
grant select, insert, update on marks to authenticated;
create function pg_temp.mark(p_kind text) returns void language sql as $$
  insert into marks values (p_kind, (select coalesce(max(id), 0) from public.activity_logs), null) $$;

select pg_temp.mark('r1');
select pg_temp.as_admin();
update marks set result = public.admin_review_submission(pg_temp.i('r1s'), 'revision_requested', 'Tighten it',
  'client_revision', 'Client asked')::text where kind = 'r1';
reset role;
select pg_temp.mark('r2');
select pg_temp.as_admin();
update marks set result = public.admin_review_submission_with_comments(pg_temp.i('r2s'), 'revision_requested', 'Tighten it',
  'client_revision', 'Client asked')::text where kind = 'r2';
reset role;
select pg_temp.mark('r3');
select pg_temp.as_admin();
update marks set result = public.admin_review_submission_with_comments(pg_temp.i('r3s'), 'revision_requested', 'Tighten it',
  'client_revision', 'Client asked', '{}')::text where kind = 'r3';
reset role;
select pg_temp.mark('r4');
select pg_temp.as_admin();
update marks set result = coalesce(public.admin_review_submission(pg_temp.i('r4s'), 'approved')::text, 'null') where kind = 'r4';
reset role;
select pg_temp.mark('r5');
select pg_temp.as_admin();
update marks set result = coalesce(public.admin_review_submission_with_comments(pg_temp.i('r5s'), 'approved', null, null,
  null, null)::text, 'null') where kind = 'r5';
reset role;

create function pg_temp.review_facts(p_n int) returns text language sql as $$
  select concat_ws('|',
    (select outcome || ':' || coalesce(feedback, '-') || ':' || (reviewed_by = 'a4000000-0000-0000-0000-00000000000a')
       from public.submissions where id = pg_temp.i('r' || p_n || 's')),
    (select string_agg(type || ':' || coalesce(round_number::text, '-') || ':' || beyond_allowance || ':' || reason || ':' || status
       || ':' || (created_by = 'a4000000-0000-0000-0000-00000000000a') || ':' || (r.id::text = (select result from marks where kind = 'r' || p_n)), ',')
       from public.revision_requests r where project_id = pg_temp.i('r' || p_n)),
    (select status from public.projects where id = pg_temp.i('r' || p_n)),
    (select string_agg(pay.status::text, ',' order by pay.status::text) from public.payments pay
       where pay.assignment_id = pg_temp.i('asg_r' || p_n)),
    (select count(*) from public.review_comments c join public.revision_requests r on r.id = c.revision_request_id
       where r.project_id = pg_temp.i('r' || p_n)));
$$;
select ok((select result is not null from marks where kind = 'r2') and (select result is not null from marks where kind = 'r3'),
  'the wrapper returns the new revision request id like the original');
select is(pg_temp.review_facts(2), pg_temp.review_facts(1),
  'revision requested: wrapper with null comments = admin_review_submission (submission, round, project, payments)');
select is(pg_temp.review_facts(3), pg_temp.review_facts(1),
  'revision requested: wrapper with an empty comment list = admin_review_submission');
select is(pg_temp.review_facts(5), pg_temp.review_facts(4), 'approved: wrapper = admin_review_submission');
select is((select result from marks where kind = 'r5'), (select result from marks where kind = 'r4'), 'approved: both return null');
select is(pg_temp.audit_shape((select at from marks where kind = 'r2'), pg_temp.i('r2'), pg_temp.i('r2s')),
  pg_temp.audit_shape((select at from marks where kind = 'r1'), pg_temp.i('r1'), pg_temp.i('r1s')),
  'revision requested: identical audit rows (ids aside)');
select is(pg_temp.audit_shape((select at from marks where kind = 'r3'), pg_temp.i('r3'), pg_temp.i('r3s')),
  pg_temp.audit_shape((select at from marks where kind = 'r1'), pg_temp.i('r1'), pg_temp.i('r1s')),
  'empty comment list: identical audit rows');
select is(pg_temp.audit_shape((select at from marks where kind = 'r5'), pg_temp.i('r5'), pg_temp.i('r5s')),
  pg_temp.audit_shape((select at from marks where kind = 'r4'), pg_temp.i('r4'), pg_temp.i('r4s')),
  'approved: identical audit rows');
select ok(array_length(pg_temp.audit_shape((select at from marks where kind = 'r1'), pg_temp.i('r1'), pg_temp.i('r1s')), 1) >= 2,
  'the compared audit includes the review and the change request rows');
select ok(not exists (select 1 from public.activity_logs l where l.id > (select at from marks where kind = 'r1')
  and l.action = 'review.comments_attached'), 'no attach audit without comments');
select ok(exists (select 1 from public.notifications where kind = 'revision_requested' and entity_id = pg_temp.i('r2'))
  and exists (select 1 from public.notifications where kind = 'revision_requested' and entity_id = pg_temp.i('r1')),
  'both paths notify the editor through the existing revision_requested notification');

-- ---------------------------------------------------------------------------
-- One step: review P version 1 and send approved comments with the new round
-- ---------------------------------------------------------------------------
select is(pg_temp.state_as('a4000000-0000-0000-0000-00000000000a', 'aal2',
  format($f$ select public.admin_review_submission_with_comments(%L, 'approved', null, null, null, array[%L]::uuid[]) $f$,
    pg_temp.i('p1'), pg_temp.i('c1'))), 'ES422', 'approving with comments is refused (comments go only with a change request)');
select is(pg_temp.state_as('a4000000-0000-0000-0000-00000000000a', 'aal2',
  format($f$ select public.admin_review_submission_with_comments(%L, 'revision_requested', 'Fix', 'client_revision', 'Client', array[%L, %L]::uuid[]) $f$,
    pg_temp.i('p1'), pg_temp.i('c1'), pg_temp.i('qc1'))), 'ES409',
  'a comment of another project fails the whole step');
select is((select outcome::text || ':' || (select count(*) from public.revision_requests where project_id = pg_temp.i('p'))
  from public.submissions where id = pg_temp.i('p1')), null, 'after the failed step version 1 is still unreviewed');
select is(pg_temp.state_as('a4000000-0000-0000-0000-00000000000a', 'aal2',
  format($f$ select public.admin_review_submission_with_comments(%L, 'revision_requested', 'Fix', 'client_revision', 'Client', array[%L]::uuid[]) $f$,
    pg_temp.i('p1'), pg_temp.i('c3'))), 'ES409', 'a rejected comment fails the whole step');
select is((select count(*)::int from public.revision_requests where project_id = pg_temp.i('p')), 0,
  'no round was created by the failed steps');

select pg_temp.as_admin();
insert into ids select 'rr1', public.admin_review_submission_with_comments(pg_temp.i('p1'), 'revision_requested',
  'See the timecoded notes', 'client_revision', 'Client asked for changes', array[pg_temp.i('c1'), pg_temp.i('c2'), pg_temp.i('c1')]);
reset role;
select is((select string_agg(id::text, ',' order by position_ms) from public.review_comments where revision_request_id = pg_temp.i('rr1')),
  pg_temp.i('c1') || ',' || pg_temp.i('c2'), 'the chosen comments are attached to the new round (duplicates ignored)');
select is((select type || ':' || round_number || ':' || status from public.revision_requests where id = pg_temp.i('rr1')),
  'client_revision:1:requested', 'the round itself is created by the unchanged review logic');
select is((select count(*)::int from public.activity_logs where action = 'review.comments_attached'
  and details ->> 'revision_request_id' = pg_temp.i('rr1')::text and (details ->> 'attached')::int = 2), 1,
  'the attach is audited once with ids and a count');
select is((select count(*)::int from public.notifications where kind = 'revision_requested' and entity_id = pg_temp.i('p')
  and recipient_id = 'a4000000-0000-0000-0000-000000000001'), 1, 'the editor is notified once, by the existing round notification');

-- Standalone attach: idempotent, all or nothing, no side effects.
insert into marks values ('pfacts2', 0, pg_temp.money_facts(pg_temp.i('p')));
create function pg_temp.attach(p_rr text, p_kinds text[]) returns text language sql as $$
  select pg_temp.value_as('a4000000-0000-0000-0000-00000000000a', 'aal2',
    format('select public.admin_attach_review_comments(%L, %L::uuid[])', pg_temp.i(p_rr),
      (select array_agg(coalesce(pg_temp.i(k), gen_random_uuid())) from unnest(p_kinds) k))) $$;
select is(pg_temp.attach('rr1', array['c1', 'c2']), '0', 'attaching the same comments again changes nothing (idempotent)');
select is(pg_temp.attach('rr1', array['c5', 'c3']), 'ERR ES409', 'an approved and a rejected comment together: refused');
select is((select revision_request_id from public.review_comments where id = pg_temp.i('c5')), null,
  'all or nothing: the approved comment was not attached either');
select is(pg_temp.attach('rr1', array['c4']), 'ERR ES409', 'an awaiting comment cannot be attached');
select is(pg_temp.attach('rr1', array['qc1']), 'ERR ES409', 'a comment of another project cannot be attached');
select is((select revision_request_id from public.review_comments where id = pg_temp.i('qc1')), null, 'the Q comment stays unattached');
select is(pg_temp.attach('rr1', array['nope']), 'ERR ES422', 'an unknown comment id is ES422');
select is(pg_temp.attach('rr1', array[]::text[]), 'ERR ES422', 'an empty list is ES422');
select is(pg_temp.state_as('a4000000-0000-0000-0000-00000000000a', 'aal2',
  format('select public.admin_attach_review_comments(%L, array[%L]::uuid[])', gen_random_uuid(), pg_temp.i('c5'))),
  'ES422', 'an unknown change request is ES422');
select is(pg_temp.attach('rr1', array['c5']), '1', 'an approved comment of the same version can be attached later');
select is(pg_temp.money_facts(pg_temp.i('p')), (select result from marks where kind = 'pfacts2'),
  'attaching created no round, charge, quote, adjustment, payment, allowance or status change');
select is((select count(*)::int from public.revision_requests where project_id = pg_temp.i('p')), 1,
  'still exactly one round on P');

-- ---------------------------------------------------------------------------
-- Editor reads
-- ---------------------------------------------------------------------------
select is(pg_temp.visible_as('a4000000-0000-0000-0000-000000000001', 'aal1', pg_temp.feed_sql('p')), 3::bigint,
  'editor A sees the three attached approved items on P');
select is(pg_temp.value_as('a4000000-0000-0000-0000-000000000001', 'aal1',
  format($f$ select string_agg(f::text, ';' order by position_ms) from public.editor_list_feedback_items(%L) f $f$, pg_temp.i('p'))),
  format(E'(%s,%s,1,1000,"Trim two frames at the logo cut\nKeep the music",approved_for_editor,client_revision,requested);'
    '(%s,%s,1,2000,"Lower the music under the voice by 3 dB",approved_for_editor,client_revision,requested);'
    '(%s,%s,1,5000,"Warm up the grade",approved_for_editor,client_revision,requested)',
    pg_temp.i('c1'), pg_temp.i('rr1'), pg_temp.i('c2'), pg_temp.i('rr1'), pg_temp.i('c5'), pg_temp.i('rr1')),
  'editor A gets id, round, version, time, the edited instruction, status, round type and round status');
select is(pg_temp.value_as('a4000000-0000-0000-0000-000000000001', 'aal1',
  format($f$ select count(*) from public.editor_list_feedback_items(%L) f
    where f::text ~ '(ORIGINAL|Client Person|SECRET|Music is too loud)' $f$, pg_temp.i('p'))), '0',
  'editor A never receives the original text, reviewer name or internal notes');
select is(pg_temp.value_as('a4000000-0000-0000-0000-000000000001', 'aal1',
  format($f$ select count(*) from public.editor_list_feedback_items(%L) where id in (%L, %L, %L) $f$, pg_temp.i('p'),
    pg_temp.i('c3'), pg_temp.i('c4'), pg_temp.i('c6'))), '0', 'rejected and unmoderated comments never reach the editor');
select is(pg_temp.visible_as('a4000000-0000-0000-0000-000000000002', 'aal1', pg_temp.feed_sql('q')), 0::bigint,
  'editor B sees nothing on Q: its approved comment is not attached to a round');
select is(pg_temp.visible_as('a4000000-0000-0000-0000-000000000001', 'aal1', 'select * from public.review_comments'), -1::bigint,
  'editor A still cannot read review_comments directly');
update public.editor_profiles set access_status = 'suspended' where user_id = 'a4000000-0000-0000-0000-000000000001';
select is(pg_temp.state_as('a4000000-0000-0000-0000-000000000001', 'aal1', pg_temp.feed_sql('p')), 'ES403',
  'a suspended editor is ES403');
update public.editor_profiles set access_status = 'active' where user_id = 'a4000000-0000-0000-0000-000000000001';

-- Resolve / reopen on attached comments.
select is(split_part(pg_temp.moderate_err('c2', 'reject', null, 'No'), ' ', 1), 'ES409', 'an attached comment cannot be rejected');
select is(split_part(pg_temp.moderate_err('c2', 'approve', 'Different words'), ' ', 1), 'ES409',
  'an attached comment''s instruction cannot change');
select is(pg_temp.moderate('c1', 'resolve'), 'resolved', 'an attached approved comment can be resolved');
select is((select resolved_by::text from public.review_comments where id = pg_temp.i('c1')), 'a4000000-0000-0000-0000-00000000000a',
  'resolved_by records the admin');
select is(pg_temp.value_as('a4000000-0000-0000-0000-000000000001', 'aal1',
  format('select status from public.editor_list_feedback_items(%L) where id = %L', pg_temp.i('p'), pg_temp.i('c1'))), 'resolved',
  'the editor sees the item as resolved');
select is(pg_temp.moderate('c1', 'reopen'), 'reopened', 'a resolved comment can be reopened');
select is((select (resolved_at is null)::text || ':' || (revision_request_id = pg_temp.i('rr1')) from public.review_comments where id = pg_temp.i('c1')),
  'true:true', 'reopening clears the resolution and keeps the round');
select is(pg_temp.visible_as('a4000000-0000-0000-0000-000000000001', 'aal1', pg_temp.feed_sql('p')), 2::bigint,
  'a reopened item is hidden from the editor until it is approved again');
select is(split_part(pg_temp.moderate_err('c1', 'reject', null, 'No'), ' ', 1), 'ES409', 'a reopened attached comment cannot be rejected');
select is(pg_temp.moderate('c1', 'approve'), 'approved_for_editor', 'a reopened attached comment can be approved again (same instruction)');

-- Version rule: v2 gets its own round; a version 1 comment cannot go with it, and closed rounds take none.
select pg_temp.as_user('a4000000-0000-0000-0000-000000000001');
select public.editor_acknowledge_revision(pg_temp.i('rr1'));
reset role;
select is(pg_temp.err_as('a4000000-0000-0000-0000-00000000000a', 'aal2',
  format('select public.admin_attach_review_comments(%L, array[%L]::uuid[])', pg_temp.i('rr1'), pg_temp.i('c10'))),
  'ES409 This round is already under way or closed, so it cannot change. Send these comments with a new change request.',
  'an acknowledged round takes no more comments');
select is(pg_temp.attach('rr1', array['c1']), 'ERR ES409', 'not even an idempotent repeat once the round is acknowledged');
select pg_temp.as_user('a4000000-0000-0000-0000-000000000001');
select public.editor_acknowledge_revision(pg_temp.i('rr1'), true);
reset role;
select is(pg_temp.attach('rr1', array['c10']), 'ERR ES409', 'an in-progress round takes no more comments');
select throws_ok(format($f$ update public.review_comments set revision_request_id = %L where id = %L $f$, pg_temp.i('rr1'), pg_temp.i('c10')),
  'ES409', null, 'the guard also refuses attaching to a round already under way');
select pg_temp.as_user('a4000000-0000-0000-0000-000000000001');
insert into ids select 'p2', public.editor_submit_work(pg_temp.i('asg_p'), 'https://drive.example/p2');
select pg_temp.as_admin();
insert into ids select 's_p2', public.admin_create_review_session(pg_temp.i('p2'), 'direct', 'https://videos.example/p2.mp4');
insert into tok select 'p2', public.admin_create_review_link(pg_temp.i('s_p2')) ->> 'token';
reset role;
select pg_temp.comment('v2c1', 'p2', 1500, 'ORIGINAL-V2 still a jump cut');
select is(pg_temp.moderate('v2c1', 'approve', 'Smooth the jump cut at 1.5 s'), 'approved_for_editor', 'approve the version 2 comment');
select is(pg_temp.moderate('c7_missing', 'approve'), 'ERR ES422', 'a missing comment id is ES422');
select is(pg_temp.attach('rr1', array['v2c1']), 'ERR ES409', 'a resubmitted (closed) round takes no more comments');
select pg_temp.as_admin();
insert into ids select 'rr2', public.admin_review_submission_with_comments(pg_temp.i('p2'), 'revision_requested',
  'One more fix', 'editor_correction', 'Missed note', array[pg_temp.i('v2c1')]);
reset role;
select is(pg_temp.moderate('c4', 'approve', 'Check c4'), 'approved_for_editor', 'approve the version 1 comment c4');
select is(pg_temp.attach('rr2', array['c4']), 'ERR ES409', 'a version 1 comment cannot go with the version 2 round');
select is(pg_temp.err_as('a4000000-0000-0000-0000-00000000000a', 'aal2',
  format('select public.admin_attach_review_comments(%L, array[%L]::uuid[])', pg_temp.i('rr2'), pg_temp.i('c4'))),
  'ES409 Only comments on the version that led to this change request can be attached.', 'with a clear message');
select is(pg_temp.value_as('a4000000-0000-0000-0000-000000000001', 'aal1',
  format($f$ select string_agg(version || ':' || round_type || ':' || round_status, ',' order by version, position_ms)
    from public.editor_list_feedback_items(%L) $f$, pg_temp.i('p'))),
  '1:client_revision:resubmitted,1:client_revision:resubmitted,1:client_revision:resubmitted,2:editor_correction:requested',
  'editor A sees items grouped by round, each with its version, round type and round status');

-- ---------------------------------------------------------------------------
-- Guard: originals immutable, attach integrity, no delete or truncate
-- ---------------------------------------------------------------------------
select throws_ok(format($f$ update public.review_comments set body = 'Changed' where id = %L $f$, pg_temp.i('c1')),
  'ES409', 'The original comment cannot be changed.', 'the original text stays immutable');
select throws_ok(format($f$ update public.review_comments set reviewer_label = 'X' where id = %L $f$, pg_temp.i('c1')),
  'ES409', 'The original comment cannot be changed.', 'the reviewer label stays immutable');
select throws_ok(format($f$ update public.review_comments set position_ms = 9 where id = %L $f$, pg_temp.i('c1')),
  'ES409', 'The original comment cannot be changed.', 'the time stays immutable');
select throws_ok(format($f$ update public.review_comments set submission_id = %L, session_id = %L where id = %L $f$,
  pg_temp.i('p2'), pg_temp.i('s_p2'), pg_temp.i('c1')), 'ES409', 'The original comment cannot be changed.',
  'a comment never moves to another version');
select throws_ok(format($f$ update public.review_comments set revision_request_id = %L where id = %L $f$, pg_temp.i('rr2'), pg_temp.i('c1')),
  'ES409', 'A comment stays with the change request it was sent with.', 'an attached comment never moves to another round');
select throws_ok(format($f$ update public.review_comments set revision_request_id = %L where id = %L $f$, pg_temp.i('rr1'), pg_temp.i('c3')),
  'ES409', null, 'a rejected comment cannot be attached directly');
select throws_ok(format($f$ update public.review_comments set revision_request_id = %L where id = %L $f$, pg_temp.i('rr2'), pg_temp.i('qc1')),
  'ES409', null, 'a comment of another version cannot be attached directly');
select throws_ok(format($f$ update public.review_comments set status = 'resolved', resolved_at = now() where id = %L $f$, pg_temp.i('c3')),
  'ES409', null, 'an invalid transition is refused (rejected -> resolved)');
select throws_ok(format($f$ update public.review_comments set editor_instruction = 'Sneaky' where id = %L $f$, pg_temp.i('c2')),
  'ES409', null, 'the instruction of a sent comment cannot change, even directly');
select throws_ok(format($f$ update public.review_comments set resolved_at = now(), resolved_by = moderated_by where id = %L $f$, pg_temp.i('c2')),
  'ES409', 'The resolution of a comment changes only when it is resolved or reopened.',
  'the resolution cannot change without a status change');
select throws_ok(format($f$ delete from public.review_comments where id = %L $f$, pg_temp.i('c1')),
  'ES409', 'Review history cannot be deleted.', 'comments are never deleted');
select throws_ok('truncate public.review_comments', 'ES409', 'Review history cannot be deleted.', 'comments are never truncated');
select throws_ok(format($f$ insert into public.review_comments (session_id, submission_id, link_id, position_ms, body, status, editor_instruction)
  select session_id, submission_id, link_id, 1, 'Injected', 'approved_for_editor', 'x' from public.review_comments where id = %L $f$,
  pg_temp.i('c2')), 'ES409', 'A new comment starts unmoderated.', 'a comment cannot be inserted already approved');

-- ---------------------------------------------------------------------------
-- Other round kinds: disputed (rejected / needs discussion) and scope change; cap; archived
-- ---------------------------------------------------------------------------
insert into ids select 'asg_d', pg_temp.started('Moderation D film', 'a4000000-0000-0000-0000-000000000001');
insert into ids select 'asg_s', pg_temp.started('Moderation S film', 'a4000000-0000-0000-0000-000000000001');
insert into ids select 'd', project_id from public.assignments where id = pg_temp.i('asg_d');
insert into ids select 's', project_id from public.assignments where id = pg_temp.i('asg_s');
select pg_temp.as_user('a4000000-0000-0000-0000-000000000001');
insert into ids select 'd1', public.editor_submit_work(pg_temp.i('asg_d'), 'https://drive.example/d1');
insert into ids select 's1', public.editor_submit_work(pg_temp.i('asg_s'), 'https://drive.example/s1');
select pg_temp.as_admin();
insert into tok select 'd', public.admin_create_review_link(public.admin_create_review_session(pg_temp.i('d1'), 'direct',
  'https://videos.example/d1.mp4')) ->> 'token';
insert into tok select 's', public.admin_create_review_link(public.admin_create_review_session(pg_temp.i('s1'), 'direct',
  'https://videos.example/s1.mp4')) ->> 'token';
reset role;
select pg_temp.comment('dc1', 'd', 1000, 'D one');
select pg_temp.comment('dc2', 'd', 2000, 'D two');
select pg_temp.comment('sc1', 's', 1000, 'S one');
select is(array[pg_temp.moderate('dc1', 'approve', 'D one'), pg_temp.moderate('dc2', 'approve', 'D two'),
    pg_temp.moderate('sc1', 'approve', 'S one')],
  array['approved_for_editor', 'approved_for_editor', 'approved_for_editor'], 'approve the D and S comments');
select is(pg_temp.state_as('a4000000-0000-0000-0000-00000000000a', 'aal2',
  format($f$ select public.admin_review_submission_with_comments(%L, 'bogus', 'x', 'client_revision', 'y', array[%L]::uuid[]) $f$,
    pg_temp.i('d1'), pg_temp.i('dc1'))), 'ES422', 'the wrapper with comments and an invalid outcome is ES422');
select pg_temp.as_admin();
insert into ids select 'rrd', public.admin_review_submission_with_comments(pg_temp.i('d1'), 'rejected_needs_discussion',
  'Needs a call', 'client_revision', 'To discuss', array[pg_temp.i('dc1')]);
insert into ids select 'rrs', public.admin_review_submission_with_comments(pg_temp.i('s1'), 'scope_change_required',
  'Out of scope', null, 'New scene requested');
reset role;
select is((select r.status || ':' || (select count(*) from public.review_comments c where c.revision_request_id = r.id)
  from public.revision_requests r where r.id = pg_temp.i('rrd')), 'disputed:1',
  'rejected / needs discussion: the wrapper attaches to the disputed round it has just created');
select is(pg_temp.attach('rrd', array['dc2']), 'ERR ES409', 'a standalone attach to a disputed round is refused');
select is((select type || ':' || status from public.revision_requests where id = pg_temp.i('rrs')), 'scope_change:requested',
  'scope change required creates a requested scope change round');
select is(pg_temp.attach('rrs', array['sc1']), '1', 'a requested scope change round takes approved comments');
select is(pg_temp.attach('rrs', (select array_agg('none-' || n) from generate_series(1, 201) n)), 'ERR ES422',
  'more than 200 comments at a time is ES422');
update public.projects set archived_at = now() where id = pg_temp.i('s');
select is(array[split_part(pg_temp.moderate_err('sc1', 'note', null, 'Archived'), ' ', 1),
    pg_temp.attach('rrs', array['sc1'])], array['ES409', 'ERR ES409'],
  'archived project: moderation and attach are ES409');

-- ---------------------------------------------------------------------------
-- Admin queue
-- ---------------------------------------------------------------------------
select is(pg_temp.state_as('a4000000-0000-0000-0000-00000000000a', 'aal2', $$ select * from public.admin_list_review_queue('bogus') $$),
  'ES422', 'an unknown status filter is ES422');
select is(pg_temp.value_as('a4000000-0000-0000-0000-00000000000a', 'aal2',
  format($f$ select string_agg(status, ',' order by position_ms) from public.admin_list_review_queue(null, %L, 1) $f$, pg_temp.i('p'))),
  'approved_for_editor,approved_for_editor,rejected,approved_for_editor,approved_for_editor,rejected,approved_for_editor',
  'project and version filters: every version 1 comment of P with its status');
select is(pg_temp.value_as('a4000000-0000-0000-0000-00000000000a', 'aal2',
  format($f$ select project_title || '|' || version || '|' || position_ms || '|' || body || '|' || coalesce(reviewer_label, '-')
    || '|' || internal_note from public.admin_list_review_queue('rejected', %L) where id = %L $f$, pg_temp.i('p'), pg_temp.i('c3'))),
  'Moderation P film|1|3000|ORIGINAL-C3 change the whole concept|-|Out of scope: SECRET-NOTE concept change',
  'the admin queue shows project title, version, time, original text, reviewer label and note');
select is(pg_temp.value_as('a4000000-0000-0000-0000-00000000000a', 'aal2',
  $$ select count(*) from public.admin_list_review_queue('awaiting_admin') where project_title like 'Moderation %' $$), '0',
  'nothing of these projects is awaiting moderation any more');
select pg_temp.comment('c9', 'q', 2000, 'Fresh one');
select is(pg_temp.value_as('a4000000-0000-0000-0000-00000000000a', 'aal2',
  $$ select string_agg(body, ',') from public.admin_list_review_queue('awaiting_admin') where project_title like 'Moderation %' $$),
  'Fresh one', 'a new comment appears in the awaiting queue');

select is(pg_temp.value_as('a4000000-0000-0000-0000-00000000000a', 'aal2', 'select public.admin_count_review_queue()'),
  pg_temp.value_as('a4000000-0000-0000-0000-00000000000a', 'aal2', $$ select count(*)::text from public.admin_list_review_queue('awaiting_admin') $$),
  'the count function matches the awaiting queue');
select is(pg_temp.value_as('a4000000-0000-0000-0000-00000000000a', 'aal2', $$ select public.admin_count_review_queue('rejected') $$),
  pg_temp.value_as('a4000000-0000-0000-0000-00000000000a', 'aal2', $$ select count(*)::text from public.admin_list_review_queue('rejected') $$),
  'the count function takes a status');
select is(array[pg_temp.state_as('a4000000-0000-0000-0000-00000000000a', 'aal2', $$ select public.admin_count_review_queue('bogus') $$),
    pg_temp.state_as('a4000000-0000-0000-0000-00000000000a', 'aal2', $$ select public.admin_count_review_queue(null) $$)],
  array['ES422', 'ES422'], 'the count function refuses an unknown or null status');

-- Editor visibility follows the active assignment and the 'assigned' stage.
select is(pg_temp.err_as('a4000000-0000-0000-0000-000000000002', 'aal1', pg_temp.feed_sql('q')), 'ok',
  'editor B can read Q while assigned');
set local session_replication_role = replica;
update public.projects set status = 'cancelled' where id = pg_temp.i('q');
update public.assignments set status = 'reassigned', closed_at = now() where id = pg_temp.i('asg_p');
set local session_replication_role = origin;
select is(pg_temp.state_as('a4000000-0000-0000-0000-000000000002', 'aal1', pg_temp.feed_sql('q')), 'ES403',
  'after the project is cancelled, editor B is ES403');
select is(pg_temp.state_as('a4000000-0000-0000-0000-000000000001', 'aal1', pg_temp.feed_sql('p')), 'ES403',
  'after editor A is replaced (assignment reassigned), editor A is ES403');

select * from finish();
rollback;
