-- Editor workspace Phase 2a: client video review foundation. Plan:
-- docs/EDITOR_WORKSPACE_ARCHITECTURE.md sections 3, 5, 10 and 11 (owner decisions 2026-11-17 and
-- the Drive feasibility result 2026-11-21).
--
--   * A review session reviews exactly one VERSION: a submission (submissions.version). A comment
--     always belongs to the version of its session and never moves; another version is another
--     session. Old versions stay readable by admins.
--   * The reviewer is a new principal with no account: their authority is a review link token.
--     Tokens are 256-bit random values shown ONCE at creation; only their SHA-256 is stored and
--     looked up by equality on the hash column (the token itself is never compared, stored or
--     logged). Any unknown, malformed, expired or revoked token gives the SAME ES403 message.
--   * Every table: RLS on, no policies, no grants to anon or authenticated. All access goes
--     through the functions below (admin_* need an MFA admin; review_* authorise by token only).
--   * Comments start 'awaiting_admin' and are 'client' comments only in 2a. The original text is
--     immutable (trigger). Sessions, links, comments and the access counters are never deleted or
--     truncated (triggers): review history is kept. Classification stays per revision ROUND
--     (Phase 3, decision 2): nothing here touches revision_requests, pay or allowance.
--   * Video: a provider-independent source (provider + id). 'gdrive' holds a Drive file id parsed
--     from an https Drive link by the app; 'direct' holds an https video URL. No media is stored.
--   * Text: the reviewer's name may not contain control, zero-width or bidi-override characters;
--     the comment may not either, except newlines (CRLF is stored as LF). ES422 in the function,
--     check constraints on the table.
--   * Concurrency: review_add_comment locks the link (FOR UPDATE) and then the session (FOR
--     SHARE); admin_close_review_session locks the session FOR UPDATE, so a comment can never land
--     on a session that a concurrent close has just closed (and the insert trigger re-checks
--     'open'). Lock order is always link, then session.
--   * Reads stay cheap: review_get bumps the link's view counter and last_used_at at most once a
--     minute per link (the hourly access counter follows the same throttle).
--   * Abuse limits: 30 comments per link per rolling hour and 500 per link in total (ES409),
--     serialised by a lock on the link row. review_access_log keeps coarse hourly counters per link
--     only: no IP addresses, user agents or other personal data.
--   * Audit rows (activity_logs, entity 'project') hold ids and field names only, never comment
--     text, reviewer names, video ids or tokens.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.review_sessions (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete restrict,
  -- The version under review.
  submission_id uuid not null references public.submissions (id) on delete restrict,
  status text not null default 'open' check (status in ('open', 'closed')),
  -- Shown to the reviewer, e.g. "First cut". The display title is always the project's title.
  version_label text check (char_length(version_label) between 1 and 120 and btrim(version_label) <> ''),
  instructions text check (char_length(instructions) between 1 and 2000 and btrim(instructions) <> ''),
  -- No comments after this moment (owner decision 2026-11-17).
  review_deadline timestamptz,
  video_provider text not null check (video_provider in ('gdrive', 'direct')),
  video_ref text not null,
  duration_ms integer check (duration_ms between 1 and 86400000),
  fps_num integer check (fps_num between 1 and 240000),
  fps_den integer check (fps_den between 1 and 1001),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  closed_at timestamptz,
  closed_by uuid references public.profiles (id) on delete set null,
  constraint review_sessions_video_ref_chk check (
    (video_provider = 'gdrive' and video_ref ~ '^[A-Za-z0-9_-]{10,200}$')
    or (video_provider = 'direct' and video_ref ~ '^https://[^\s]+$' and char_length(video_ref) <= 2048)),
  constraint review_sessions_fps_chk check ((fps_num is null) = (fps_den is null)),
  constraint review_sessions_closed_chk check ((status = 'closed') = (closed_at is not null))
);
comment on table public.review_sessions is
  'Client review of one version (submission). No grants: read and written only through admin_* and review_* functions.';
create unique index review_sessions_open_key on public.review_sessions (submission_id) where status = 'open';
create index review_sessions_project_idx on public.review_sessions (project_id, created_at desc);
create index review_sessions_submission_idx on public.review_sessions (submission_id);
create index review_sessions_created_by_idx on public.review_sessions (created_by);
create index review_sessions_closed_by_idx on public.review_sessions (closed_by);
create trigger review_sessions_set_updated_at
  before update on public.review_sessions
  for each row execute function private.set_updated_at();

create table public.review_links (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.review_sessions (id) on delete restrict,
  -- SHA-256 of the token. The token itself is never stored.
  token_hash bytea not null check (octet_length(token_hash) = 32),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  revoked_by uuid references public.profiles (id) on delete set null,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  view_count integer not null default 0 check (view_count >= 0),
  comment_count integer not null default 0 check (comment_count >= 0),
  last_used_at timestamptz,
  constraint review_links_token_hash_key unique (token_hash)
);
comment on table public.review_links is
  'Revocable review links. token_hash = sha256(token); the token is shown once at creation. No grants.';
create index review_links_session_idx on public.review_links (session_id, created_at desc);
create index review_links_created_by_idx on public.review_links (created_by);
create index review_links_revoked_by_idx on public.review_links (revoked_by);

create table public.review_comments (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.review_sessions (id) on delete restrict,
  -- The exact version commented on (always the session's submission).
  submission_id uuid not null references public.submissions (id) on delete restrict,
  -- The review link that created a client comment.
  link_id uuid references public.review_links (id) on delete restrict,
  position_ms integer not null check (position_ms between 0 and 86400000),
  -- Copied from the session when known (frame display).
  fps_num integer check (fps_num between 1 and 240000),
  fps_den integer check (fps_den between 1 and 1001),
  -- The original text: immutable (trigger).
  body text not null check (char_length(body) between 1 and 2000 and btrim(body) <> ''
    and body !~ '[\u0001-\u0009\u000b-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]'),
  author_kind text not null default 'client' check (author_kind in ('client')),
  status text not null default 'awaiting_admin' check (status in ('awaiting_admin')),
  -- A display name the reviewer typed (optional). Never an identity.
  reviewer_label text check (char_length(reviewer_label) between 1 and 80 and btrim(reviewer_label) <> ''
    and reviewer_label !~ '[\u0001-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]'),
  -- Reserved for drawings or shapes (not built).
  annotation jsonb,
  created_at timestamptz not null default clock_timestamp(),
  constraint review_comments_fps_chk check ((fps_num is null) = (fps_den is null)),
  constraint review_comments_client_link_chk check (author_kind <> 'client' or link_id is not null)
);
comment on table public.review_comments is
  'Timecoded reviewer comments on one version. Original text immutable, never deleted. No grants.';
create index review_comments_session_idx on public.review_comments (session_id, position_ms);
create index review_comments_submission_idx on public.review_comments (submission_id);
create index review_comments_link_idx on public.review_comments (link_id, created_at);

create table public.review_access_log (
  id bigint generated always as identity primary key,
  link_id uuid not null references public.review_links (id) on delete restrict,
  event text not null check (event in ('view', 'comment')),
  -- Start of the hour this counter covers. Coarse counts only: no IPs, agents or other PII.
  bucket_start timestamptz not null,
  event_count integer not null default 1 check (event_count >= 1),
  created_at timestamptz not null default now(),
  constraint review_access_log_bucket_key unique (link_id, event, bucket_start)
);
comment on table public.review_access_log is
  'Hourly view and comment counters per review link. No IP addresses or personal data. No grants.';

alter table public.review_sessions enable row level security;
alter table public.review_links enable row level security;
alter table public.review_comments enable row level security;
alter table public.review_access_log enable row level security;
revoke all on public.review_sessions, public.review_links, public.review_comments,
  public.review_access_log from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Guard triggers
-- ---------------------------------------------------------------------------

-- A session reviews a submission of its own project; what it reviews never changes; closed stays closed.
create function private.review_sessions_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if not exists (select 1 from public.submissions s
                   where s.id = new.submission_id and s.project_id = new.project_id) then
      raise exception 'A review must be for a version of its own project.' using errcode = 'ES409';
    end if;
    return new;
  end if;
  if new.project_id is distinct from old.project_id
     or new.submission_id is distinct from old.submission_id
     or new.video_provider is distinct from old.video_provider
     or new.video_ref is distinct from old.video_ref
     or new.created_at is distinct from old.created_at then
    raise exception 'The version and video of a review cannot be changed. Create a new review instead.'
      using errcode = 'ES409';
  end if;
  if old.status = 'closed' and new.status <> 'closed' then
    raise exception 'A closed review cannot be reopened. Create a new review instead.' using errcode = 'ES409';
  end if;
  return new;
end;
$$;

create trigger review_sessions_guard
  before insert or update on public.review_sessions
  for each row execute function private.review_sessions_guard();

-- A link is created for an open session; its token, session and expiry never change; a revocation
-- is final. Only the usage counters and the revocation may change.
create function private.review_links_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if not exists (select 1 from public.review_sessions s where s.id = new.session_id and s.status = 'open') then
      raise exception 'Links can only be created for an open review.' using errcode = 'ES409';
    end if;
    return new;
  end if;
  if new.session_id is distinct from old.session_id
     or new.token_hash is distinct from old.token_hash
     or new.expires_at is distinct from old.expires_at
     or new.created_at is distinct from old.created_at
     or (old.revoked_at is not null and new.revoked_at is distinct from old.revoked_at) then
    raise exception 'A review link cannot be changed. Revoke it and create a new one.' using errcode = 'ES409';
  end if;
  return new;
end;
$$;

create trigger review_links_guard
  before insert or update on public.review_links
  for each row execute function private.review_links_guard();

-- A comment belongs to the version of its session (and its link to that session). Only its
-- moderation status may change later; the original text, time, version and author never do.
create function private.review_comments_guard()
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
    return new;
  end if;
  if new.session_id is distinct from old.session_id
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
  return new;
end;
$$;

create trigger review_comments_guard
  before insert or update on public.review_comments
  for each row execute function private.review_comments_guard();

-- Review history is kept: sessions, links, comments and access counters are never deleted or
-- truncated. The access log stays small (one row per link, event and hour; no personal data), so
-- no pruning is needed; if it ever is, that needs its own reviewed migration.
create function private.review_prevent_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  raise exception 'Review history cannot be deleted.' using errcode = 'ES409';
end;
$$;

create trigger review_sessions_no_delete
  before delete on public.review_sessions
  for each row execute function private.review_prevent_delete();
create trigger review_links_no_delete
  before delete on public.review_links
  for each row execute function private.review_prevent_delete();
create trigger review_comments_no_delete
  before delete on public.review_comments
  for each row execute function private.review_prevent_delete();
create trigger review_access_log_no_delete
  before delete on public.review_access_log
  for each row execute function private.review_prevent_delete();
create trigger review_comments_no_truncate
  before truncate on public.review_comments
  for each statement execute function private.review_prevent_delete();
create trigger review_sessions_no_truncate
  before truncate on public.review_sessions
  for each statement execute function private.review_prevent_delete();
create trigger review_links_no_truncate
  before truncate on public.review_links
  for each statement execute function private.review_prevent_delete();
create trigger review_access_log_no_truncate
  before truncate on public.review_access_log
  for each statement execute function private.review_prevent_delete();

-- ---------------------------------------------------------------------------
-- Private helpers
-- ---------------------------------------------------------------------------

-- The link for a token, or the one generic ES403 (unknown, malformed, expired, revoked, or the
-- project archived: never says which). Lookup is by equality on the hash column only.
create function private.review_valid_link(p_token text, p_lock boolean)
returns public.review_links
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v public.review_links;
  v_hash bytea;
begin
  if p_token is not null and p_token ~ '^[A-Za-z0-9_-]{43}$' then
    v_hash := sha256(convert_to(p_token, 'UTF8'));
    if p_lock then
      select * into v from public.review_links l where l.token_hash = v_hash for update;
    else
      select * into v from public.review_links l where l.token_hash = v_hash;
    end if;
  end if;
  if v.id is null or v.revoked_at is not null or v.expires_at <= now()
     or exists (select 1 from public.review_sessions s join public.projects p on p.id = s.project_id
                where s.id = v.session_id and p.archived_at is not null) then
    raise exception 'This review link is not valid. It may have expired or been withdrawn. Please ask the studio for a new link.'
      using errcode = 'ES403';
  end if;
  return v;
end;
$$;

-- Adds one to the link's hourly counter for an event.
create function private.review_count_event(p_link_id uuid, p_event text)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  insert into public.review_access_log (link_id, event, bucket_start)
  values (p_link_id, p_event, date_trunc('hour', now(), 'UTC'))
  on conflict (link_id, event, bucket_start)
  do update set event_count = public.review_access_log.event_count + 1;
$$;

-- A comment as the reviewer may see it (exact key set; pgTAP asserts it).
create function private.review_comment_json(c public.review_comments)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('id', c.id, 'position_ms', c.position_ms, 'body', c.body,
    'reviewer_label', c.reviewer_label, 'created_at', c.created_at);
$$;

-- ---------------------------------------------------------------------------
-- Admin functions (MFA admin)
-- ---------------------------------------------------------------------------
create function public.admin_create_review_session(
  p_submission_id uuid,
  p_video_provider text,
  p_video_ref text,
  p_version_label text default null,
  p_instructions text default null,
  p_review_deadline timestamptz default null,
  p_duration_ms integer default null,
  p_fps_num integer default null,
  p_fps_den integer default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin uuid := private.require_admin();
  v_sub public.submissions%rowtype;
  v_archived timestamptz;
  v_id uuid;
  v_label text := nullif(btrim(p_version_label), '');
  v_instructions text := nullif(btrim(p_instructions), '');
  v_ref text := btrim(p_video_ref);
begin
  select * into v_sub from public.submissions s where s.id = p_submission_id;
  if v_sub.id is null then
    raise exception 'Choose a submitted version to review.' using errcode = 'ES422';
  end if;
  select p.archived_at into v_archived from public.projects p where p.id = v_sub.project_id for share;
  if v_archived is not null then
    raise exception 'This project is archived. Restore it first.' using errcode = 'ES409';
  end if;
  if p_video_provider is null or p_video_provider not in ('gdrive', 'direct') then
    raise exception 'Choose where the review video is stored.' using errcode = 'ES422';
  end if;
  if (p_video_provider = 'gdrive' and (v_ref is null or v_ref !~ '^[A-Za-z0-9_-]{10,200}$'))
     or (p_video_provider = 'direct'
         and (v_ref is null or v_ref !~ '^https://[^\s]+$' or char_length(v_ref) > 2048)) then
    raise exception 'The video link is not valid.' using errcode = 'ES422';
  end if;
  if char_length(v_label) > 120 then
    raise exception 'The version label can be at most 120 characters.' using errcode = 'ES422';
  end if;
  if char_length(v_instructions) > 2000 then
    raise exception 'Instructions can be at most 2,000 characters.' using errcode = 'ES422';
  end if;
  if p_review_deadline is not null and p_review_deadline <= now() then
    raise exception 'The review deadline must be in the future.' using errcode = 'ES422';
  end if;
  if p_duration_ms is not null and (p_duration_ms < 1 or p_duration_ms > 86400000) then
    raise exception 'The video length is not valid.' using errcode = 'ES422';
  end if;
  if (p_fps_num is null) <> (p_fps_den is null)
     or (p_fps_num is not null and (p_fps_num not between 1 and 240000 or p_fps_den not between 1 and 1001)) then
    raise exception 'The frame rate is not valid.' using errcode = 'ES422';
  end if;

  begin
    insert into public.review_sessions (project_id, submission_id, version_label, instructions,
      review_deadline, video_provider, video_ref, duration_ms, fps_num, fps_den, created_by)
    values (v_sub.project_id, v_sub.id, v_label, v_instructions, p_review_deadline, p_video_provider,
      v_ref, p_duration_ms, p_fps_num, p_fps_den, v_admin)
    returning id into v_id;
  exception
    when unique_violation then
      raise exception 'This version already has an open review. Close it before starting another.'
        using errcode = 'ES409';
  end;

  insert into public.activity_logs (actor_id, action, entity_type, entity_id, details)
  values (v_admin, 'review.session_created', 'project', v_sub.project_id::text,
    jsonb_build_object('session_id', v_id, 'submission_id', v_sub.id, 'version', v_sub.version,
      'provider', p_video_provider,
      'fields', to_jsonb(array_remove(array[
        case when v_label is not null then 'version_label' end,
        case when v_instructions is not null then 'instructions' end,
        case when p_review_deadline is not null then 'review_deadline' end,
        case when p_duration_ms is not null then 'duration_ms' end,
        case when p_fps_num is not null then 'fps' end], null))));
  return v_id;
end;
$$;

create function public.admin_close_review_session(p_session_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin uuid := private.require_admin();
  v public.review_sessions%rowtype;
begin
  select * into v from public.review_sessions s where s.id = p_session_id for update;
  if v.id is null then
    raise exception 'Review not found.' using errcode = 'ES422';
  end if;
  if v.status = 'closed' then
    raise exception 'This review is already closed.' using errcode = 'ES409';
  end if;
  update public.review_sessions
  set status = 'closed', closed_at = now(), closed_by = v_admin
  where id = v.id;
  insert into public.activity_logs (actor_id, action, entity_type, entity_id, details)
  values (v_admin, 'review.session_closed', 'project', v.project_id::text,
    jsonb_build_object('session_id', v.id, 'submission_id', v.submission_id));
end;
$$;

-- Returns {link_id, token, expires_at}. The plain token exists only in this result.
create function public.admin_create_review_link(p_session_id uuid, p_expires_in_days integer default 14)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin uuid := private.require_admin();
  v public.review_sessions%rowtype;
  v_archived timestamptz;
  v_token text;
  v_link uuid;
  v_expires timestamptz;
begin
  select * into v from public.review_sessions s where s.id = p_session_id for share;
  if v.id is null then
    raise exception 'Review not found.' using errcode = 'ES422';
  end if;
  if v.status <> 'open' then
    raise exception 'This review is closed. Start a new review to share a link.' using errcode = 'ES409';
  end if;
  select p.archived_at into v_archived from public.projects p where p.id = v.project_id;
  if v_archived is not null then
    raise exception 'This project is archived. Restore it first.' using errcode = 'ES409';
  end if;
  if p_expires_in_days is null or p_expires_in_days not between 1 and 90 then
    raise exception 'Choose an expiry between 1 and 90 days.' using errcode = 'ES422';
  end if;
  if (select count(*) from public.review_links l
      where l.session_id = v.id and l.revoked_at is null and l.expires_at > now()) >= 20 then
    raise exception 'This review already has 20 active links. Revoke one first.' using errcode = 'ES409';
  end if;

  -- 32 random bytes, base64url without padding (43 characters).
  v_token := rtrim(translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/', '-_'), '=');
  v_expires := now() + make_interval(days => p_expires_in_days);
  insert into public.review_links (session_id, token_hash, expires_at, created_by)
  values (v.id, sha256(convert_to(v_token, 'UTF8')), v_expires, v_admin)
  returning id into v_link;

  insert into public.activity_logs (actor_id, action, entity_type, entity_id, details)
  values (v_admin, 'review.link_created', 'project', v.project_id::text,
    jsonb_build_object('session_id', v.id, 'link_id', v_link, 'expires_in_days', p_expires_in_days));
  return jsonb_build_object('link_id', v_link, 'token', v_token, 'expires_at', v_expires);
end;
$$;

create function public.admin_revoke_review_link(p_link_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin uuid := private.require_admin();
  v public.review_links%rowtype;
  v_project uuid;
begin
  select * into v from public.review_links l where l.id = p_link_id for update;
  if v.id is null then
    raise exception 'Review link not found.' using errcode = 'ES422';
  end if;
  if v.revoked_at is not null then
    raise exception 'This link is already revoked.' using errcode = 'ES409';
  end if;
  update public.review_links set revoked_at = now(), revoked_by = v_admin where id = v.id;
  select s.project_id into v_project from public.review_sessions s where s.id = v.session_id;
  insert into public.activity_logs (actor_id, action, entity_type, entity_id, details)
  values (v_admin, 'review.link_revoked', 'project', v_project::text,
    jsonb_build_object('session_id', v.session_id, 'link_id', v.id));
end;
$$;

-- Every review of a project (all versions, newest first) with its links (never a token or hash).
create function public.admin_list_review_sessions(p_project_id uuid)
returns table (
  id uuid,
  submission_id uuid,
  version integer,
  version_label text,
  status text,
  video_provider text,
  video_ref text,
  review_deadline timestamptz,
  instructions text,
  duration_ms integer,
  fps_num integer,
  fps_den integer,
  created_at timestamptz,
  closed_at timestamptz,
  comment_count bigint,
  links jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  perform private.require_admin();
  return query
  select s.id, s.submission_id, sub.version, s.version_label, s.status, s.video_provider, s.video_ref,
    s.review_deadline, s.instructions, s.duration_ms, s.fps_num, s.fps_den, s.created_at, s.closed_at,
    (select count(*) from public.review_comments c where c.session_id = s.id),
    coalesce((select jsonb_agg(jsonb_build_object(
        'id', l.id, 'created_at', l.created_at, 'expires_at', l.expires_at, 'revoked_at', l.revoked_at,
        'view_count', l.view_count, 'comment_count', l.comment_count, 'last_used_at', l.last_used_at,
        'state', case when l.revoked_at is not null then 'revoked'
                      when l.expires_at <= now() then 'expired' else 'active' end)
        order by l.created_at desc)
      from public.review_links l where l.session_id = s.id), '[]'::jsonb)
  from public.review_sessions s
  join public.submissions sub on sub.id = s.submission_id
  where s.project_id = p_project_id
  order by sub.version desc, s.created_at desc
  limit 200;
end;
$$;

-- Original reviewer comments of a project with the version each belongs to.
create function public.admin_list_review_comments(p_project_id uuid)
returns table (
  id uuid,
  session_id uuid,
  submission_id uuid,
  version integer,
  position_ms integer,
  fps_num integer,
  fps_den integer,
  body text,
  reviewer_label text,
  author_kind text,
  status text,
  link_id uuid,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  perform private.require_admin();
  return query
  select c.id, c.session_id, c.submission_id, sub.version, c.position_ms, c.fps_num, c.fps_den, c.body,
    c.reviewer_label, c.author_kind, c.status, c.link_id, c.created_at
  from public.review_comments c
  join public.review_sessions s on s.id = c.session_id
  join public.submissions sub on sub.id = c.submission_id
  where s.project_id = p_project_id
  order by sub.version desc, c.position_ms, c.created_at
  limit 2000;
end;
$$;

-- ---------------------------------------------------------------------------
-- Token functions (anyone holding a valid link; no account needed)
-- ---------------------------------------------------------------------------

-- What a reviewer sees: the project's title, the version, the video source, deadline,
-- instructions and the comments made through THIS link. Nothing about editors, pay, notes,
-- internal statuses or other projects.
create function public.review_get(p_token text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_link public.review_links := private.review_valid_link(p_token, false);
  v public.review_sessions%rowtype;
  v_version integer;
  v_title text;
  v_comments jsonb;
begin
  select * into v from public.review_sessions s where s.id = v_link.session_id;
  select sub.version into v_version from public.submissions sub where sub.id = v.submission_id;
  select p.title into v_title from public.projects p where p.id = v.project_id;
  select coalesce(jsonb_agg(private.review_comment_json(c) order by c.position_ms, c.created_at), '[]'::jsonb)
  into v_comments
  from public.review_comments c where c.link_id = v_link.id;

  -- Count a view at most once a minute per link, so reloads and re-renders do not write each time.
  if v_link.last_used_at is null or v_link.last_used_at < now() - interval '1 minute' then
    update public.review_links set view_count = view_count + 1, last_used_at = now() where id = v_link.id;
    perform private.review_count_event(v_link.id, 'view');
  end if;

  return jsonb_build_object(
    'title', v_title,
    'version_number', v_version,
    'version_label', v.version_label,
    'video', jsonb_build_object('provider', v.video_provider, 'ref', v.video_ref),
    'duration_ms', v.duration_ms,
    'fps', case when v.fps_num is null then null
                else jsonb_build_object('num', v.fps_num, 'den', v.fps_den) end,
    'review_deadline', v.review_deadline,
    'instructions', v.instructions,
    'accepting_comments', v.status = 'open' and (v.review_deadline is null or v.review_deadline > now()),
    'comments', v_comments);
end;
$$;

-- Adds a timecoded comment through a link. Returns the comment (same keys as review_get).
create function public.review_add_comment(
  p_token text,
  p_position_ms integer,
  p_body text,
  p_reviewer_label text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  -- Locks the link row: serialises this link's comments so the limits cannot be raced past.
  v_link public.review_links := private.review_valid_link(p_token, true);
  v public.review_sessions%rowtype;
  v_body text := btrim(replace(p_body, E'\r\n', E'\n'));
  v_label text := nullif(btrim(p_reviewer_label), '');
  v_comment public.review_comments%rowtype;
begin
  -- FOR SHARE conflicts with admin_close_review_session's FOR UPDATE: a close either waits for
  -- this comment or this call sees the session closed (lock order: link, then session).
  select * into v from public.review_sessions s where s.id = v_link.session_id for share;
  if v.status <> 'open' then
    raise exception 'This review is closed. Comments can no longer be added.' using errcode = 'ES409';
  end if;
  if v.review_deadline is not null and v.review_deadline <= now() then
    raise exception 'The review deadline has passed. Comments can no longer be added.' using errcode = 'ES409';
  end if;
  if v_body is null or v_body = '' then
    raise exception 'Please write a comment.' using errcode = 'ES422';
  end if;
  if char_length(v_body) > 2000 then
    raise exception 'A comment can be at most 2,000 characters.' using errcode = 'ES422';
  end if;
  if v_body ~ '[\u0001-\u0009\u000b-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]' then
    raise exception 'The comment contains characters that cannot be used (hidden or control characters).'
      using errcode = 'ES422';
  end if;
  if char_length(v_label) > 80 then
    raise exception 'Your name can be at most 80 characters.' using errcode = 'ES422';
  end if;
  if v_label ~ '[\u0001-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]' then
    raise exception 'Your name contains characters that cannot be used (hidden or control characters).'
      using errcode = 'ES422';
  end if;
  if p_position_ms is null or p_position_ms < 0 or p_position_ms > 86400000 then
    raise exception 'The comment time is not valid.' using errcode = 'ES422';
  end if;
  if v.duration_ms is not null and p_position_ms > v.duration_ms + 1000 then
    raise exception 'The comment time is after the end of the video.' using errcode = 'ES422';
  end if;
  if (select count(*) from public.review_comments c
      where c.link_id = v_link.id and c.created_at > now() - interval '1 hour') >= 30 then
    raise exception 'You have added many comments in the last hour. Please wait a little and try again.'
      using errcode = 'ES409';
  end if;
  if v_link.comment_count >= 500 then
    raise exception 'This link has reached its comment limit. Please contact the studio.' using errcode = 'ES409';
  end if;

  insert into public.review_comments (session_id, submission_id, link_id, position_ms, fps_num, fps_den,
    body, reviewer_label)
  values (v.id, v.submission_id, v_link.id, p_position_ms, v.fps_num, v.fps_den, v_body, v_label)
  returning * into v_comment;

  update public.review_links
  set comment_count = comment_count + 1, last_used_at = now()
  where id = v_link.id;
  perform private.review_count_event(v_link.id, 'comment');

  -- No actor: the reviewer has no account. Ids only.
  insert into public.activity_logs (actor_id, action, entity_type, entity_id, details)
  values (null, 'review.comment_added', 'project', v.project_id::text,
    jsonb_build_object('session_id', v.id, 'submission_id', v.submission_id, 'link_id', v_link.id,
      'comment_id', v_comment.id));

  return private.review_comment_json(v_comment);
end;
$$;

-- ---------------------------------------------------------------------------
-- Function privileges: private helpers reach no API role; public functions are executable by
-- anon and authenticated and authorise in the body (guardrails 000 and 046).
-- ---------------------------------------------------------------------------
revoke all on function
  private.review_sessions_guard(), private.review_links_guard(), private.review_comments_guard(),
  private.review_prevent_delete(), private.review_valid_link(text, boolean),
  private.review_count_event(uuid, text), private.review_comment_json(public.review_comments)
from public, anon, authenticated, service_role;

revoke all on function
  public.admin_create_review_session(uuid, text, text, text, text, timestamptz, integer, integer, integer),
  public.admin_close_review_session(uuid),
  public.admin_create_review_link(uuid, integer),
  public.admin_revoke_review_link(uuid),
  public.admin_list_review_sessions(uuid),
  public.admin_list_review_comments(uuid),
  public.review_get(text),
  public.review_add_comment(text, integer, text, text)
from public, anon, authenticated;
grant execute on function
  public.admin_create_review_session(uuid, text, text, text, text, timestamptz, integer, integer, integer),
  public.admin_close_review_session(uuid),
  public.admin_create_review_link(uuid, integer),
  public.admin_revoke_review_link(uuid),
  public.admin_list_review_sessions(uuid),
  public.admin_list_review_comments(uuid),
  public.review_get(text),
  public.review_add_comment(text, integer, text, text)
to anon, authenticated;
