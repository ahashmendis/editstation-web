-- Editor workspace Phase 2a: review sessions, hashed review links, timecoded comments.
-- As anon, pending applicant, editor A, editor B, a client user, admin with and without MFA, and a
-- token visitor (anon or any signed-in role) with a valid, expired, revoked, wrong, malformed or
-- other-session token.
begin;

create extension if not exists pgtap with schema extensions;

select plan(108);

-- ---------------------------------------------------------------------------
-- Helpers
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
returns void language sql as $$ select pg_temp.as_user('a2000000-0000-0000-0000-00000000000a', 'aal2') $$;

-- Started assignment (offer accepted, confirmed, brief confirmed, work started) for a new project.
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

-- Runs p_sql as the caller (null = anon); 'ok' or '<SQLSTATE> <message>'. Always rolls back.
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

-- Same, SQLSTATE only.
create function pg_temp.state_as(p_uid uuid, p_aal text, p_sql text)
returns text language sql as $$ select split_part(pg_temp.err_as(p_uid, p_aal, p_sql), ' ', 1) $$;

-- Runs p_sql as the caller and keeps its effect. 'ok' or the SQLSTATE.
create function pg_temp.do_as(p_uid uuid, p_aal text, p_sql text)
returns text language plpgsql as $$
declare
  v text := 'ok';
begin
  begin
    if p_uid is null then perform pg_temp.as_anon(); else perform pg_temp.as_user(p_uid, p_aal); end if;
    execute p_sql;
  exception when others then
    v := sqlstate;
  end;
  reset role;
  return v;
end;
$$;

-- A scalar result of p_sql as the caller (as text), or 'ERR <sqlstate>'. Keeps its effect.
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

-- Rows the caller can read from a query, or -1 when the read is refused outright.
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

-- review_get / review_add_comment calls as SQL text for the helpers.
create function pg_temp.get_sql(p_kind text) returns text language sql as $$
  select format('select public.review_get(%L)', pg_temp.t(p_kind)) $$;
create function pg_temp.add_sql(p_kind text, p_ms int, p_body text, p_label text default null) returns text
language sql as $$
  select format('select public.review_add_comment(%L, %s, %L, %L)', pg_temp.t(p_kind), coalesce(p_ms::text, 'null'),
    p_body, p_label) $$;

-- People: admin ...0a, editor A ...01, editor B ...02, applicant ...03, client user ...11.
insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data, email_confirmed_at, encrypted_password) values
  ('a2000000-0000-0000-0000-00000000000a', 'r2a-admin@test.local', '{}', '{}', now(), 'x'),
  ('a2000000-0000-0000-0000-000000000001', 'r2a-editor-a@test.local', '{}', '{}', now(), 'x'),
  ('a2000000-0000-0000-0000-000000000002', 'r2a-editor-b@test.local', '{}', '{}', now(), 'x'),
  ('a2000000-0000-0000-0000-000000000003', 'r2a-applicant@test.local', '{}', '{}', now(), 'x'),
  ('a2000000-0000-0000-0000-000000000011', 'r2a-client@test.local', '{}', '{"client_invite": true}', now(), 'x');
select private.grant_admin_by_email('r2a-admin@test.local', 'test');
update public.editor_profiles set access_status = 'active'
where user_id in ('a2000000-0000-0000-0000-000000000001', 'a2000000-0000-0000-0000-000000000002');
insert into public.editor_applications (editor_id) values ('a2000000-0000-0000-0000-000000000003');
insert into public.clients (id, name, email) values
  ('a3000000-0000-0000-0000-000000000001', 'Review Client', 'r2a-client-rec@example.com');
insert into public.client_users (user_id, client_id) values
  ('a2000000-0000-0000-0000-000000000011', 'a3000000-0000-0000-0000-000000000001');

-- Projects P (editor A) and Q (editor B), each with version 1; P gets version 2 after a revision.
insert into ids select 'asg_p', pg_temp.started('Review P film', 'a2000000-0000-0000-0000-000000000001');
insert into ids select 'asg_q', pg_temp.started('Review Q film', 'a2000000-0000-0000-0000-000000000002');
insert into ids select 'p', project_id from public.assignments where id = pg_temp.i('asg_p');
insert into ids select 'q', project_id from public.assignments where id = pg_temp.i('asg_q');
update public.project_internal set internal_notes = 'SECRET-INTERNAL-NOTE', client_id = 'a3000000-0000-0000-0000-000000000001'
where project_id = pg_temp.i('p');

select pg_temp.as_user('a2000000-0000-0000-0000-000000000001');
insert into ids select 'p1', public.editor_submit_work(pg_temp.i('asg_p'), 'https://drive.example/p1');
select pg_temp.as_user('a2000000-0000-0000-0000-000000000002');
insert into ids select 'q1', public.editor_submit_work(pg_temp.i('asg_q'), 'https://drive.example/q1');
select pg_temp.as_admin();
insert into ids select 'rev_p', public.admin_review_submission(pg_temp.i('p1'), 'revision_requested',
  'Tighten the intro', 'client_revision', 'Client asked for a shorter intro');
select pg_temp.as_user('a2000000-0000-0000-0000-000000000001');
select public.editor_acknowledge_revision(pg_temp.i('rev_p'), true);
insert into ids select 'p2', public.editor_submit_work(pg_temp.i('asg_p'), 'https://drive.example/p2');
reset role;

-- ---------------------------------------------------------------------------
-- Schema
-- ---------------------------------------------------------------------------
select has_table('public', 'review_sessions', 'review_sessions exists');
select has_table('public', 'review_links', 'review_links exists');
select has_table('public', 'review_comments', 'review_comments exists');
select has_table('public', 'review_access_log', 'review_access_log exists');
select ok((select bool_and(relrowsecurity) from pg_class where oid in ('public.review_sessions'::regclass,
  'public.review_links'::regclass, 'public.review_comments'::regclass, 'public.review_access_log'::regclass)),
  'RLS is on for every review table');
select is_empty($$ select policyname from pg_policies where schemaname = 'public' and tablename like 'review_%' $$,
  'review tables have no policies (default deny)');
select is_empty($$ select t || ' ' || r || ' ' || p from unnest(array['public.review_sessions', 'public.review_links',
    'public.review_comments', 'public.review_access_log']) t, unnest(array['anon', 'authenticated']) r,
    unnest(array['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger']) p
  where has_table_privilege(r, t, p) $$,
  'anon and authenticated have no privilege on any review table');
select columns_are('public', 'review_links', array['id', 'session_id', 'token_hash', 'expires_at', 'revoked_at',
  'revoked_by', 'created_by', 'created_at', 'view_count', 'comment_count', 'last_used_at'],
  'review_links stores the token hash only (no token column)');
select columns_are('public', 'review_access_log', array['id', 'link_id', 'event', 'bucket_start', 'event_count',
  'created_at'], 'review_access_log holds coarse counters only (no IP or agent columns)');
select columns_are('public', 'review_comments', array['id', 'session_id', 'submission_id', 'link_id', 'position_ms',
  'fps_num', 'fps_den', 'body', 'author_kind', 'status', 'reviewer_label', 'annotation', 'created_at',
  -- Phase 3a moderation columns (tested in 120_review_3a).
  'editor_instruction', 'internal_note', 'moderated_by', 'moderated_at', 'resolved_at', 'resolved_by',
  'revision_request_id'],
  'review_comments columns (annotation reserved)');
select is_empty($$ select table_name || '.' || column_name from information_schema.columns
  where table_schema = 'public' and table_name like 'review_%'
    and column_name ~ '(price|amount|currency|email|phone|editor|ip|agent|note)'
    -- Phase 3a: the admin-written instruction and the admin-only note (never an editor identity).
    and (table_name, column_name) not in (('review_comments', 'editor_instruction'), ('review_comments', 'internal_note')) $$,
  'review tables hold no pricing, money, contact, editor, IP or note columns (except the 3a moderation text)');
select ok(not has_function_privilege('anon', 'private.review_valid_link(text, boolean)', 'execute')
  and not has_function_privilege('authenticated', 'private.review_valid_link(text, boolean)', 'execute')
  and not has_function_privilege('authenticated', 'private.review_count_event(uuid, text)', 'execute'),
  'review helpers are not executable by API roles');

-- ---------------------------------------------------------------------------
-- Admin functions: authorisation
-- ---------------------------------------------------------------------------
create function pg_temp.admin_states(p_uid uuid, p_aal text) returns text[] language sql as $$
  select array[
    pg_temp.state_as(p_uid, p_aal, format($f$ select public.admin_create_review_session(%L, 'gdrive', '1AbCdEfGhIjKlMnOp') $f$, pg_temp.i('p1'))),
    pg_temp.state_as(p_uid, p_aal, format('select public.admin_close_review_session(%L)', gen_random_uuid())),
    pg_temp.state_as(p_uid, p_aal, format('select public.admin_create_review_link(%L)', gen_random_uuid())),
    pg_temp.state_as(p_uid, p_aal, format('select public.admin_revoke_review_link(%L)', gen_random_uuid())),
    pg_temp.state_as(p_uid, p_aal, format('select * from public.admin_list_review_sessions(%L)', pg_temp.i('p'))),
    pg_temp.state_as(p_uid, p_aal, format('select * from public.admin_list_review_comments(%L)', pg_temp.i('p')))]
$$;

select is(pg_temp.admin_states(null, null), array['ES401', 'ES401', 'ES401', 'ES401', 'ES401', 'ES401'],
  'anon: every admin review function is ES401');
select is(pg_temp.admin_states('a2000000-0000-0000-0000-000000000003', 'aal1'),
  array['ES403', 'ES403', 'ES403', 'ES403', 'ES403', 'ES403'], 'applicant: every admin review function is ES403');
select is(pg_temp.admin_states('a2000000-0000-0000-0000-000000000001', 'aal1'),
  array['ES403', 'ES403', 'ES403', 'ES403', 'ES403', 'ES403'], 'editor A: every admin review function is ES403');
select is(pg_temp.admin_states('a2000000-0000-0000-0000-000000000002', 'aal1'),
  array['ES403', 'ES403', 'ES403', 'ES403', 'ES403', 'ES403'], 'editor B: every admin review function is ES403');
select is(pg_temp.admin_states('a2000000-0000-0000-0000-000000000011', 'aal1'),
  array['ES403', 'ES403', 'ES403', 'ES403', 'ES403', 'ES403'], 'client user: every admin review function is ES403');
select is(pg_temp.admin_states('a2000000-0000-0000-0000-00000000000a', 'aal1'),
  array['ES403', 'ES403', 'ES403', 'ES403', 'ES403', 'ES403'], 'admin without MFA: every admin review function is ES403');

-- ---------------------------------------------------------------------------
-- Admin creates sessions and links
-- ---------------------------------------------------------------------------
select is(pg_temp.state_as('a2000000-0000-0000-0000-00000000000a', 'aal2',
  format($f$ select public.admin_create_review_session(%L, 'youtube', 'abcdefghijk') $f$, pg_temp.i('p1'))),
  'ES422', 'an unknown provider is refused');
select is(pg_temp.state_as('a2000000-0000-0000-0000-00000000000a', 'aal2',
  format($f$ select public.admin_create_review_session(%L, 'gdrive', 'folders/abc') $f$, pg_temp.i('p1'))),
  'ES422', 'a malformed Drive file id is refused');
select is(pg_temp.state_as('a2000000-0000-0000-0000-00000000000a', 'aal2',
  format($f$ select public.admin_create_review_session(%L, 'direct', 'http://example.com/a.mp4') $f$, pg_temp.i('p1'))),
  'ES422', 'a non-https direct URL is refused');
select is(pg_temp.state_as('a2000000-0000-0000-0000-00000000000a', 'aal2',
  format($f$ select public.admin_create_review_session(%L, 'gdrive', '1AbCdEfGhIjKlMnOp', null, null, now() - interval '1 minute') $f$,
    pg_temp.i('p1'))), 'ES422', 'a review deadline in the past is refused');
select is(pg_temp.state_as('a2000000-0000-0000-0000-00000000000a', 'aal2',
  format($f$ select public.admin_create_review_session(%L, 'gdrive', '1AbCdEfGhIjKlMnOp', null, null, null, null, 25, null) $f$,
    pg_temp.i('p1'))), 'ES422', 'a half-given frame rate is refused');
select is(pg_temp.state_as('a2000000-0000-0000-0000-00000000000a', 'aal2',
  format($f$ select public.admin_create_review_session(%L, 'gdrive', '1AbCdEfGhIjKlMnOp') $f$, gen_random_uuid())),
  'ES422', 'an unknown version is refused');

select pg_temp.as_admin();
insert into ids select 's_p1', public.admin_create_review_session(pg_temp.i('p1'), 'gdrive', '1AbCdEfGhIjKlMnOpQrStUv',
  'First cut', 'Please comment on pacing.', null, 60000, 25, 1);
insert into ids select 's_q1', public.admin_create_review_session(pg_temp.i('q1'), 'direct',
  'https://videos.example/q1.mp4');
insert into tok select 'a', public.admin_create_review_link(pg_temp.i('s_p1')) ->> 'token';
insert into tok select 'b', public.admin_create_review_link(pg_temp.i('s_p1'), 3) ->> 'token';
insert into tok select 'r', public.admin_create_review_link(pg_temp.i('s_p1')) ->> 'token';
insert into tok select 'q', public.admin_create_review_link(pg_temp.i('s_q1'), 90) ->> 'token';
reset role;
insert into ids select 'l_' || kind, (select l.id from public.review_links l
  where l.token_hash = sha256(convert_to(token, 'UTF8'))) from tok;

select ok((select bool_and(token ~ '^[A-Za-z0-9_-]{43}$') from tok), 'tokens are 43 base64url characters (256 bits)');
select is((select count(*)::int from public.review_links where id in (select id from ids where kind like 'l\_%')), 4,
  'each returned token matches exactly one stored hash');
select ok((select expires_at between now() + interval '13 days 23 hours' and now() + interval '14 days 1 hour'
  from public.review_links where id = pg_temp.i('l_a')), 'links expire after 14 days by default');
select ok((select expires_at < now() + interval '3 days 1 hour' from public.review_links where id = pg_temp.i('l_b')),
  'the admin can set a shorter expiry');
select is(array[
    pg_temp.state_as('a2000000-0000-0000-0000-00000000000a', 'aal2', format('select public.admin_create_review_link(%L, 0)', pg_temp.i('s_p1'))),
    pg_temp.state_as('a2000000-0000-0000-0000-00000000000a', 'aal2', format('select public.admin_create_review_link(%L, 91)', pg_temp.i('s_p1')))],
  array['ES422', 'ES422'], 'expiry must be between 1 and 90 days');
select is(pg_temp.state_as('a2000000-0000-0000-0000-00000000000a', 'aal2',
  format($f$ select public.admin_create_review_session(%L, 'gdrive', '1AbCdEfGhIjKlMnOp') $f$, pg_temp.i('p1'))),
  'ES409', 'a version has at most one open review');

-- An expired link (inserted directly: links cannot be back-dated through the functions).
insert into tok values ('e', repeat('e', 43));
insert into public.review_links (session_id, token_hash, expires_at, created_at)
values (pg_temp.i('s_p1'), sha256(convert_to(repeat('e', 43), 'UTF8')), now() - interval '1 minute', now() - interval '15 days');
insert into tok values ('wrong', repeat('w', 43)), ('malformed', 'short-token');

select pg_temp.as_admin();
select public.admin_revoke_review_link(pg_temp.i('l_r'));
reset role;
select is(pg_temp.state_as('a2000000-0000-0000-0000-00000000000a', 'aal2',
  format('select public.admin_revoke_review_link(%L)', pg_temp.i('l_r'))), 'ES409', 'a link cannot be revoked twice');

-- ---------------------------------------------------------------------------
-- Token visitor: reads
-- ---------------------------------------------------------------------------
select is(pg_temp.value_as(null, null, format(
    $f$ select array_agg(k order by k)::text from jsonb_object_keys(public.review_get(%L)) k $f$, pg_temp.t('a'))),
  '{accepting_comments,comments,duration_ms,fps,instructions,review_deadline,title,version_label,version_number,video}',
  'review_get returns exactly the reviewer key set');
select is(pg_temp.value_as(null, null, format(
    $f$ select array_agg(k order by k)::text from jsonb_object_keys(public.review_get(%L) -> 'video') k $f$, pg_temp.t('a'))),
  '{provider,ref}', 'the video descriptor holds only the provider and id');
select is(pg_temp.value_as(null, null, format($f$ select r ->> 'title' || '|' || (r ->> 'version_number') || '|' ||
    (r ->> 'version_label') || '|' || (r -> 'video' ->> 'provider') || '|' || (r -> 'video' ->> 'ref') || '|' ||
    (r ->> 'duration_ms') || '|' || (r -> 'fps' ->> 'num') || '/' || (r -> 'fps' ->> 'den') || '|' ||
    (r ->> 'accepting_comments') from public.review_get(%L) r $f$, pg_temp.t('a'))),
  'Review P film|1|First cut|gdrive|1AbCdEfGhIjKlMnOpQrStUv|60000|25/1|true',
  'a valid token reads its session: project title, version, video, duration, frame rate');
select is(pg_temp.value_as('a2000000-0000-0000-0000-000000000002', 'aal1', format(
    $f$ select public.review_get(%L) ->> 'title' $f$, pg_temp.t('a'))), 'Review P film',
  'authority is the token: a signed-in editor of another project reads it the same way, nothing more');
select is(pg_temp.value_as(null, null, format($f$ select public.review_get(%L) ->> 'title' $f$, pg_temp.t('q'))),
  'Review Q film', 'another token reads only its own session');

create function pg_temp.get_text(p_kind text) returns text language sql as $$
  select pg_temp.value_as(null, null, format('select public.review_get(%L)::text', pg_temp.t(p_kind))) $$;
select ok(pg_temp.get_text('a') not like '%SECRET-INTERNAL-NOTE%'
  and pg_temp.get_text('a') not like '%a2000000-0000-0000-0000-00000000000%'
  and pg_temp.get_text('a') not like '%@%'
  and pg_temp.get_text('a') not like '%LKR%'
  and pg_temp.get_text('a') not like '%drive.example%'
  and pg_temp.get_text('a') not like '%' || pg_temp.i('p')::text || '%'
  and pg_temp.get_text('a') not like '%' || pg_temp.i('p1')::text || '%'
  and pg_temp.get_text('a') not like '%Review Q film%'
  and pg_temp.get_text('a') not like '%Tighten%',
  'review_get leaks no notes, people, emails, pay, client price, editor link, internal ids, other projects or feedback');

select is(array[
    split_part(pg_temp.err_as(null, null, pg_temp.get_sql('e')), ' ', 1),
    split_part(pg_temp.err_as(null, null, pg_temp.get_sql('r')), ' ', 1),
    split_part(pg_temp.err_as(null, null, pg_temp.get_sql('wrong')), ' ', 1),
    split_part(pg_temp.err_as(null, null, pg_temp.get_sql('malformed')), ' ', 1),
    split_part(pg_temp.err_as(null, null, 'select public.review_get(null)'), ' ', 1)],
  array['ES403', 'ES403', 'ES403', 'ES403', 'ES403'],
  'expired, revoked, wrong, malformed and missing tokens are all ES403');
select is((select count(distinct m)::int from unnest(array[
    pg_temp.err_as(null, null, pg_temp.get_sql('e')),
    pg_temp.err_as(null, null, pg_temp.get_sql('r')),
    pg_temp.err_as(null, null, pg_temp.get_sql('wrong')),
    pg_temp.err_as(null, null, pg_temp.get_sql('malformed')),
    pg_temp.err_as('a2000000-0000-0000-0000-00000000000a', 'aal2', pg_temp.get_sql('e'))]) m), 1,
  'every invalid token gives the identical message (does not reveal which)');
select is((select count(distinct m)::int from unnest(array[
    pg_temp.err_as(null, null, pg_temp.add_sql('e', 1000, 'Hello')),
    pg_temp.err_as(null, null, pg_temp.add_sql('r', 1000, 'Hello')),
    pg_temp.err_as(null, null, pg_temp.add_sql('wrong', 1000, 'Hello')),
    pg_temp.err_as(null, null, pg_temp.get_sql('e'))]) m), 1,
  'adding a comment with an invalid token gives the same ES403 message as reading');
select is(array[
    pg_temp.err_as(null, null, format('select public.review_get(%L)', pg_temp.t('a') || E'\n')),
    pg_temp.err_as(null, null, format('select public.review_get(%L)', left(pg_temp.t('a'), 42)
      || case when right(pg_temp.t('a'), 1) = 'A' then 'B' else 'A' end)),
    pg_temp.err_as(null, null, format('select public.review_get(%L)', ' ' || pg_temp.t('a')))],
  array_fill(pg_temp.err_as(null, null, pg_temp.get_sql('wrong')), array[3]),
  'a token with a trailing newline, a leading space or one character off gets the generic ES403');
select is(array[
    pg_temp.err_as('a2000000-0000-0000-0000-000000000003', 'aal1', pg_temp.add_sql('wrong', 1000, 'Hi')),
    pg_temp.err_as('a2000000-0000-0000-0000-000000000001', 'aal1', pg_temp.add_sql('r', 1000, 'Hi')),
    pg_temp.err_as('a2000000-0000-0000-0000-00000000000a', 'aal2', pg_temp.add_sql('e', 1000, 'Hi'))],
  array_fill(pg_temp.err_as(null, null, pg_temp.get_sql('wrong')), array[3]),
  'applicant, editor A and the MFA admin get the same ES403 for invalid tokens when commenting');

-- ---------------------------------------------------------------------------
-- Token visitor: comments
-- ---------------------------------------------------------------------------
select is(pg_temp.value_as(null, null, format(
    $f$ select array_agg(k order by k)::text from jsonb_object_keys(public.review_add_comment(%L, 5000, '  Cut the pause here  ', 'Nimal')) k $f$,
    pg_temp.t('a'))),
  '{body,created_at,id,position_ms,reviewer_label}', 'review_add_comment returns exactly the comment key set');
select is((select body || '|' || position_ms || '|' || reviewer_label || '|' || author_kind || '|' || status || '|' ||
    fps_num || '/' || fps_den || '|' || (annotation is null)::text from public.review_comments where link_id = pg_temp.i('l_a')),
  'Cut the pause here|5000|Nimal|client|awaiting_admin|25/1|true',
  'the comment is stored trimmed, client authored, awaiting admin, with the session frame rate');
select ok((select submission_id = pg_temp.i('p1') and session_id = pg_temp.i('s_p1') from public.review_comments
  where link_id = pg_temp.i('l_a')), 'the comment belongs to the exact version of its session');
select is(pg_temp.value_as(null, null, format($f$ select jsonb_array_length(public.review_get(%L) -> 'comments')::text $f$,
  pg_temp.t('a'))), '1', 'the link sees its own comment');
select is(pg_temp.value_as(null, null, format($f$ select jsonb_array_length(public.review_get(%L) -> 'comments')::text $f$,
  pg_temp.t('b'))), '0', 'another link of the same session does not see it (2a: own link only)');
select is(pg_temp.value_as(null, null, format($f$ select array_agg(k order by k)::text
    from jsonb_object_keys(public.review_get(%L) -> 'comments' -> 0) k $f$, pg_temp.t('a'))),
  '{body,created_at,id,position_ms,reviewer_label}', 'comments in review_get have exactly the comment key set');

select is(array[
    pg_temp.state_as(null, null, pg_temp.add_sql('a', 1000, '   ')),
    pg_temp.state_as(null, null, pg_temp.add_sql('a', 1000, repeat('x', 2001))),
    pg_temp.state_as(null, null, pg_temp.add_sql('a', -1, 'Hello')),
    pg_temp.state_as(null, null, pg_temp.add_sql('a', null, 'Hello')),
    pg_temp.state_as(null, null, pg_temp.add_sql('a', 61001, 'Hello')),
    pg_temp.state_as(null, null, pg_temp.add_sql('a', 1000, 'Hello', repeat('n', 81)))],
  array['ES422', 'ES422', 'ES422', 'ES422', 'ES422', 'ES422'],
  'empty, too long, negative, missing or after-the-end times and long names are ES422');
select is(pg_temp.do_as(null, null, pg_temp.add_sql('a', 61000, repeat('x', 2000))), 'ok',
  'a 2,000 character comment within the video length is accepted');
select is(pg_temp.do_as(null, null, pg_temp.add_sql('q', 86400000, 'Last moment')), 'ok',
  'with no known duration, any time up to 24 hours is accepted');
select is(pg_temp.do_as('a2000000-0000-0000-0000-000000000011', 'aal1', pg_temp.add_sql('q', 1000, 'From a client')),
  'ok', 'a signed-in client can also comment through a link (authority is the token)');
select is(array[
    pg_temp.state_as(null, null, pg_temp.add_sql('a', 1000, 'Hello', E'Ni\u200bmal')),
    pg_temp.state_as(null, null, pg_temp.add_sql('a', 1000, 'Hello', E'Nimal\u202e')),
    pg_temp.state_as(null, null, pg_temp.add_sql('a', 1000, 'Hello', E'Ni\nmal')),
    pg_temp.state_as(null, null, pg_temp.add_sql('a', 1000, E'Bell\u0007here')),
    pg_temp.state_as(null, null, pg_temp.add_sql('a', 1000, E'Tab\there')),
    pg_temp.state_as(null, null, pg_temp.add_sql('a', 1000, E'Hidden\ufeffmark')),
    pg_temp.state_as(null, null, pg_temp.add_sql('a', 1000, E'Bidi\u2066text'))],
  array['ES422', 'ES422', 'ES422', 'ES422', 'ES422', 'ES422', 'ES422'],
  'zero-width, bidi-override and control characters are refused in the name and the comment (ES422)');
select is(pg_temp.state_as(null, null, format(
    $f$ select case when public.review_add_comment(%L, 1000, %L) ->> 'body' = E'Line one\nLine two' then 1 else 1 / (random() * 0)::int end $f$,
    pg_temp.t('a'), E'Line one\r\nLine two')),
  'ok', 'newlines are allowed in a comment and CRLF is stored as LF');
select throws_ok(format($f$ insert into public.review_comments (session_id, submission_id, link_id, position_ms, body)
  values (%L, %L, %L, 1, %L) $f$, pg_temp.i('s_p1'), pg_temp.i('p1'), pg_temp.i('l_a'), E'zero\u200bwidth'),
  '23514', null, 'the table itself refuses hidden characters in a comment (check constraint)');
update public.review_links set comment_count = comment_count + 500 where id = pg_temp.i('l_q');
select is(pg_temp.err_as(null, null, pg_temp.add_sql('q', 2000, 'Over the total')),
  'ES409 This link has reached its comment limit. Please contact the studio.', 'a link takes at most 500 comments in total');
update public.review_links set comment_count = comment_count - 500 where id = pg_temp.i('l_q');

-- Rate limit: 30 per link per hour.
select is((select count(*)::int from generate_series(1, 30) g
  where pg_temp.do_as(null, null, pg_temp.add_sql('b', g * 100, 'Note ' || g)) = 'ok'), 30,
  '30 comments in an hour are accepted');
select is(pg_temp.err_as(null, null, pg_temp.add_sql('b', 9000, 'One more')),
  'ES409 You have added many comments in the last hour. Please wait a little and try again.',
  'the 31st comment within an hour is ES409');
select is(pg_temp.do_as(null, null, pg_temp.add_sql('a', 2000, 'Other link still fine')), 'ok',
  'the limit is per link');

-- Versions: version 2 is a separate session; its comments stay on version 2.
select pg_temp.as_admin();
insert into ids select 's_p2', public.admin_create_review_session(pg_temp.i('p2'), 'gdrive', '2ZyXwVuTsRqPoNmLkJiH');
insert into tok select 'v2', public.admin_create_review_link(pg_temp.i('s_p2')) ->> 'token';
reset role;
insert into ids select 'l_v2', l.id from public.review_links l where l.token_hash = sha256(convert_to(pg_temp.t('v2'), 'UTF8'));
select is(array[
    pg_temp.state_as('a2000000-0000-0000-0000-00000000000a', 'aal2',
      format('select count(public.admin_create_review_link(%L)) from generate_series(1, 19)', pg_temp.i('s_p2'))),
    pg_temp.err_as('a2000000-0000-0000-0000-00000000000a', 'aal2',
      format('select count(public.admin_create_review_link(%L)) from generate_series(1, 20)', pg_temp.i('s_p2')))],
  array['ok', 'ES409 This review already has 20 active links. Revoke one first.'],
  'a review has at most 20 active links');
select is(pg_temp.do_as(null, null, pg_temp.add_sql('v2', 3500, 'Better now')), 'ok', 'a comment on version 2');
select is(pg_temp.value_as(null, null, format($f$ select (public.review_get(%L) ->> 'version_number') $f$, pg_temp.t('v2'))),
  '2', 'the version 2 link shows version 2');
select is((select submission_id from public.review_comments where body = 'Better now'), pg_temp.i('p2'),
  'the version 2 comment references version 2');
select is(pg_temp.value_as('a2000000-0000-0000-0000-00000000000a', 'aal2', format(
    $f$ select string_agg(version || ':' || position_ms, ',' order by version, position_ms)
        from public.admin_list_review_comments(%L) where position_ms in (3500, 5000) $f$, pg_temp.i('p'))),
  '1:5000,2:3500', 'the admin sees each original comment with the version it belongs to');
select is(pg_temp.value_as('a2000000-0000-0000-0000-00000000000a', 'aal2', format(
    $f$ select count(*)::text from public.admin_list_review_comments(%L) $f$, pg_temp.i('q'))),
  '2', 'admin comment list is per project');
select is(pg_temp.value_as('a2000000-0000-0000-0000-00000000000a', 'aal2', format(
    $f$ select body from public.admin_list_review_comments(%L) where position_ms = 5000 $f$, pg_temp.i('p'))),
  'Cut the pause here', 'the admin sees the original text');
select is(pg_temp.value_as('a2000000-0000-0000-0000-00000000000a', 'aal2', format(
    $f$ select string_agg(version::text || '/' || status, ',' order by version) from public.admin_list_review_sessions(%L) $f$,
    pg_temp.i('p'))), '1/open,2/open', 'the admin lists every review of the project with its version');
select is(pg_temp.value_as('a2000000-0000-0000-0000-00000000000a', 'aal2', format(
    $f$ select array_agg(distinct k order by k)::text from public.admin_list_review_sessions(%L) s,
        jsonb_array_elements(s.links) l, jsonb_object_keys(l) k $f$, pg_temp.i('p'))),
  '{comment_count,created_at,expires_at,id,last_used_at,revoked_at,state,view_count}',
  'the admin link list never includes a token or hash');
select is(pg_temp.value_as('a2000000-0000-0000-0000-00000000000a', 'aal2', format(
    $f$ select string_agg(l ->> 'state', ',' order by l ->> 'state') from public.admin_list_review_sessions(%L) s,
        jsonb_array_elements(s.links) l where s.id = %L $f$, pg_temp.i('p'), pg_temp.i('s_p1'))),
  'active,active,expired,revoked', 'link states: active, expired, revoked');

-- ---------------------------------------------------------------------------
-- Guard triggers (run as the table owner: no API role can write these tables at all)
-- ---------------------------------------------------------------------------
select throws_ok(format($f$ update public.review_comments set body = 'Changed' where link_id = %L $f$, pg_temp.i('l_a')),
  'ES409', 'The original comment cannot be changed.', 'the original text is immutable');
select throws_ok(format($f$ update public.review_comments set position_ms = 1 where link_id = %L $f$, pg_temp.i('l_a')),
  'ES409', null, 'the comment time is immutable');
select throws_ok(format($f$ update public.review_comments set submission_id = %L where link_id = %L $f$,
  pg_temp.i('p2'), pg_temp.i('l_a')), 'ES409', null, 'a comment never moves to another version');
select lives_ok(format($f$ update public.review_comments set status = 'awaiting_admin' where link_id = %L $f$,
  pg_temp.i('l_a')), 'only the moderation status may be written');
select throws_ok(format($f$ delete from public.review_comments where link_id = %L $f$, pg_temp.i('l_a')),
  'ES409', null, 'comments cannot be deleted');
select throws_ok('truncate public.review_comments', 'ES409', null, 'comments cannot be truncated');
select throws_ok(format($f$ delete from public.review_sessions where id = %L $f$, pg_temp.i('s_p1')),
  'ES409', null, 'reviews cannot be deleted');
select throws_ok(format($f$ insert into public.review_comments (session_id, submission_id, link_id, position_ms, body)
  values (%L, %L, %L, 1, 'x') $f$, pg_temp.i('s_p1'), pg_temp.i('p2'), pg_temp.i('l_a')),
  'ES409', null, 'a comment must be on the version of its session');
select throws_ok(format($f$ insert into public.review_comments (session_id, submission_id, link_id, position_ms, body)
  values (%L, %L, %L, 1, 'x') $f$, pg_temp.i('s_q1'), pg_temp.i('q1'), pg_temp.i('l_a')),
  'ES409', null, 'a comment must come from a link of its own session');
select throws_ok(format($f$ insert into public.review_sessions (project_id, submission_id, video_provider, video_ref)
  values (%L, %L, 'gdrive', '1AbCdEfGhIjKlMnOp') $f$, pg_temp.i('q'), pg_temp.i('p2')),
  'ES409', null, 'a session must be for a version of its own project');
select throws_ok(format($f$ update public.review_sessions set submission_id = %L where id = %L $f$,
  pg_temp.i('p1'), pg_temp.i('s_p2')), 'ES409', null, 'a session never changes version');
select throws_ok(format($f$ update public.review_links set expires_at = now() + interval '1 year' where id = %L $f$,
  pg_temp.i('l_a')), 'ES409', null, 'a link expiry cannot be extended');
select throws_ok(format($f$ update public.review_links set revoked_at = null where id = %L $f$,
  pg_temp.i('l_r')), 'ES409', null, 'a revocation is final');

-- ---------------------------------------------------------------------------
-- Deadline, closing, revoking, archiving
-- ---------------------------------------------------------------------------
update public.review_sessions set review_deadline = now() - interval '1 minute' where id = pg_temp.i('s_q1');
select is(pg_temp.err_as(null, null, pg_temp.add_sql('q', 1000, 'Late')),
  'ES409 The review deadline has passed. Comments can no longer be added.', 'no comments after the review deadline');
select is(pg_temp.value_as(null, null, format($f$ select public.review_get(%L) ->> 'accepting_comments' $f$, pg_temp.t('q'))),
  'false', 'after the deadline the review still opens, read only');

select is(pg_temp.do_as('a2000000-0000-0000-0000-00000000000a', 'aal2',
  format('select public.admin_close_review_session(%L)', pg_temp.i('s_p1'))), 'ok', 'the admin closes a review');
select is(pg_temp.state_as('a2000000-0000-0000-0000-00000000000a', 'aal2',
  format('select public.admin_close_review_session(%L)', pg_temp.i('s_p1'))), 'ES409', 'closing twice is ES409');
select is(pg_temp.err_as(null, null, pg_temp.add_sql('a', 1000, 'After close')),
  'ES409 This review is closed. Comments can no longer be added.', 'no comments on a closed review');
select is(pg_temp.value_as(null, null, format($f$ select (public.review_get(%L) ->> 'accepting_comments') || '/' ||
    jsonb_array_length(public.review_get(%L) -> 'comments') $f$, pg_temp.t('a'), pg_temp.t('a'))),
  'false/3', 'a closed review stays readable with its comments');
select is(pg_temp.state_as('a2000000-0000-0000-0000-00000000000a', 'aal2',
  format('select public.admin_create_review_link(%L)', pg_temp.i('s_p1'))), 'ES409', 'no new links for a closed review');
select is(pg_temp.state_as('a2000000-0000-0000-0000-00000000000a', 'aal2',
  format($f$ select public.admin_create_review_session(%L, 'gdrive', '1AbCdEfGhIjKlMnOpQrStUv') $f$, pg_temp.i('p1'))),
  'ok', 'after closing, the same version can get a new review');
select throws_ok(format($f$ insert into public.review_comments (session_id, submission_id, link_id, position_ms, body)
  values (%L, %L, %L, 1, 'Sneaked in') $f$, pg_temp.i('s_p1'), pg_temp.i('p1'), pg_temp.i('l_a')),
  'ES409', 'This review is closed. Comments can no longer be added.',
  'the insert trigger refuses a comment on a closed review (close race guard)');
create temp table views_before as select view_count, last_used_at from public.review_links where id = pg_temp.i('l_b');
select is(pg_temp.value_as(null, null, format($f$ select public.review_get(%L) ->> 'version_number' $f$, pg_temp.t('b'))), '1',
  'a repeat read still works');
select ok((select l.view_count = v.view_count and l.last_used_at = v.last_used_at
  from public.review_links l, views_before v where l.id = pg_temp.i('l_b')),
  'a repeat read within a minute writes nothing (views counted at most once a minute)');

select is(pg_temp.do_as('a2000000-0000-0000-0000-00000000000a', 'aal2',
  format('select public.admin_revoke_review_link(%L)', pg_temp.i('l_v2'))), 'ok', 'the admin revokes a link');
select is(split_part(pg_temp.err_as(null, null, pg_temp.get_sql('v2')), ' ', 1), 'ES403', 'a revoked link stops working at once');

-- Archived directly (archiving through the admin function needs the assignment finished first).
update public.projects set archived_at = now() where id = pg_temp.i('q');
select is(pg_temp.err_as(null, null, pg_temp.get_sql('q')), pg_temp.err_as(null, null, pg_temp.get_sql('wrong')),
  'links of an archived project fail with the same generic message');
select is(array[
    pg_temp.err_as('a2000000-0000-0000-0000-00000000000a', 'aal2',
      format($f$ select public.admin_create_review_session(%L, 'gdrive', '1AbCdEfGhIjKlMnOp') $f$, pg_temp.i('q1'))),
    pg_temp.err_as('a2000000-0000-0000-0000-00000000000a', 'aal2',
      format('select public.admin_create_review_link(%L)', pg_temp.i('s_q1')))],
  array['ES409 This project is archived. Restore it first.', 'ES409 This project is archived. Restore it first.'],
  'no new review or link on an archived project');
select throws_ok('truncate public.review_sessions cascade', 'ES409', null, 'review sessions cannot be truncated');
select throws_ok('truncate public.review_links cascade', 'ES409', null, 'review links cannot be truncated');
select throws_ok('truncate public.review_access_log', 'ES409', null, 'the access log cannot be truncated');
select throws_ok('delete from public.review_access_log', 'ES409', null, 'access counters cannot be deleted');
select throws_ok(format($f$ delete from public.review_links where id = %L $f$, pg_temp.i('l_a')),
  'ES409', null, 'links cannot be deleted');

-- ---------------------------------------------------------------------------
-- Counters and audit
-- ---------------------------------------------------------------------------
select ok((select view_count > 0 and comment_count = 3 and last_used_at is not null from public.review_links
  where id = pg_temp.i('l_a')), 'link counters record views and comments');
select ok((select count(*) = 2 from public.review_access_log where link_id = pg_temp.i('l_a')
  and event in ('view', 'comment') and event_count >= 1), 'hourly view and comment counters exist for the link');
select ok((select count(*) >= 5 from public.activity_logs where action in ('review.session_created',
  'review.link_created', 'review.link_revoked', 'review.session_closed', 'review.comment_added')
  and entity_type = 'project'), 'review actions are audited on the project');
select is_empty($$ select id from public.activity_logs where action like 'review.%'
  and (details ?| array['body', 'reviewer_label', 'video_ref', 'token', 'token_hash', 'title']
       or details::text like '%Cut the pause%' or details::text like '%Nimal%'
       or details::text like '%1AbCdEfGhIjKlMnOp%' or details::text like '%videos.example%') $$,
  'review audit rows hold ids and field names only (no text, names, video ids)');
select ok(not exists (select 1 from public.activity_logs a, tok t
  where a.action like 'review.%' and a.details::text like '%' || t.token || '%'), 'no token appears in the audit trail');

-- Table reads are refused for every API role, including the MFA admin (functions only).
create function pg_temp.reads(p_uid uuid, p_aal text) returns bigint[] language sql as $$
  select array[pg_temp.visible_as(p_uid, p_aal, 'select 1 from public.review_sessions'),
    pg_temp.visible_as(p_uid, p_aal, 'select 1 from public.review_links'),
    pg_temp.visible_as(p_uid, p_aal, 'select 1 from public.review_comments'),
    pg_temp.visible_as(p_uid, p_aal, 'select 1 from public.review_access_log')] $$;
select is(pg_temp.reads(null, null) || pg_temp.reads('a2000000-0000-0000-0000-000000000003', 'aal1')
    || pg_temp.reads('a2000000-0000-0000-0000-000000000001', 'aal1')
    || pg_temp.reads('a2000000-0000-0000-0000-000000000002', 'aal1')
    || pg_temp.reads('a2000000-0000-0000-0000-000000000011', 'aal1')
    || pg_temp.reads('a2000000-0000-0000-0000-00000000000a', 'aal2'),
  array_fill(-1::bigint, array[24]),
  'anon, applicant, editors A and B, the client user and the admin cannot read any review table directly');

select * from finish();

rollback;
