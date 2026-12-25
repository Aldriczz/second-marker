-- Up Migration

create table app_user (
  id            uuid primary key default gen_random_uuid(),
  email         text not null unique check (email = lower(email)),
  name          text not null,
  role          text not null check (role in ('coordinator', 'marker')),
  password_hash text not null
);

-- Only a hash of the cookie value is stored, so a copy of this table cannot be used to sign in.
create table session (
  token_hash text primary key,
  user_id    uuid not null references app_user (id) on delete cascade,
  expires_at timestamptz not null
);

create table login_attempt (
  id         bigint generated always as identity primary key,
  email      text not null,
  ip         text not null,
  created_at timestamptz not null default now()
);
create index login_attempt_email on login_attempt (email, created_at);
create index login_attempt_ip on login_attempt (ip, created_at);

create table assignment (
  id         uuid primary key default gen_random_uuid(),
  created_by uuid not null references app_user (id),
  course     text not null,
  title      text not null,
  tolerance  numeric(5, 2) not null check (tolerance >= 0),
  created_at timestamptz not null default now()
);
create index assignment_created_by on assignment (created_by);

create table rubric_line (
  id            uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references assignment (id) on delete cascade,
  position      smallint not null,
  title         text not null,
  guidance      text not null default '',
  max_points    numeric(5, 2) not null check (max_points > 0),
  unique (assignment_id, position)
);

create table submission (
  id            uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references assignment (id) on delete cascade,
  reference     text not null,
  work          text not null,
  status        text not null default 'unassigned'
                check (status in ('unassigned', 'marking', 'review', 'final')),
  unique (assignment_id, reference)
);

-- A mark without submitted_at is a draft.
create table mark (
  id            uuid primary key default gen_random_uuid(),
  submission_id uuid not null references submission (id) on delete cascade,
  marker_id     uuid not null references app_user (id),
  position      smallint not null check (position in (1, 2)),
  submitted_at  timestamptz,
  unique (submission_id, position),
  unique (submission_id, marker_id)
);
create index mark_marker on mark (marker_id);

create table mark_line (
  mark_id        uuid not null references mark (id) on delete cascade,
  rubric_line_id uuid not null references rubric_line (id),
  points         numeric(5, 2) check (points >= 0),
  comment        text not null default '',
  primary key (mark_id, rubric_line_id)
);

-- The primary key means a submission can be settled once only, whatever the application does.
create table final_mark (
  submission_id uuid primary key references submission (id) on delete cascade,
  points        numeric(6, 2) not null check (points >= 0),
  method        text not null check (method in ('average', 'decision')),
  reason        text,
  decided_by    uuid references app_user (id),
  decided_at    timestamptz not null default now(),
  check (method = 'average' or (length(trim(reason)) > 0 and decided_by is not null))
);

create table mark_event (
  id             bigint generated always as identity primary key,
  submission_id  uuid not null references submission (id),
  actor_id       uuid references app_user (id),
  kind           text not null check (kind in
                 ('allocated', 'points_changed', 'mark_submitted', 'averaged', 'review_opened', 'settled')),
  rubric_line_id uuid references rubric_line (id),
  old_points     numeric(6, 2),
  new_points     numeric(6, 2),
  note           text,
  created_at     timestamptz not null default now()
);
create index mark_event_submission on mark_event (submission_id, id);

create function refuse_change() returns trigger language plpgsql as $$
begin
  raise exception 'mark_event is append-only';
end
$$;

create trigger mark_event_append_only
  before update or delete on mark_event
  for each row execute function refuse_change();

-- Down Migration

drop table mark_event, final_mark, mark_line, mark, submission, rubric_line, assignment,
  login_attempt, session, app_user;
drop function refuse_change();
