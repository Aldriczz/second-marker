-- Up Migration

-- The user of the API and the worker. It owns nothing, so it cannot change a table or switch off a
-- trigger. It cannot sign in until migrate.ts gives it a password.
do $$
begin
  -- Roles belong to the whole server, and another database on it may have made this one.
  if not exists (select from pg_roles where rolname = 'second_marker_app') then
    create role second_marker_app nologin;
  end if;
end
$$;

-- Null until the person has used the link in the invitation.
alter table app_user alter column password_hash drop not null;

-- One link for each person. A new mail makes the older link useless. Only a hash is stored.
create table account_link (
  user_id    uuid primary key references app_user (id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null
);

-- Counts tries in a window of time, for the sign-in and for the mails. The key is a hash.
create table rate_limit (
  key       text primary key,
  tries     int not null,
  resets_at timestamptz not null
);
create index rate_limit_resets_at on rate_limit (resets_at);
drop table login_attempt;

grant usage on schema public to second_marker_app;
grant select, insert, update (password_hash)          on app_user         to second_marker_app;
grant select, insert, delete                          on session          to second_marker_app;
grant select, insert, update, delete                  on account_link     to second_marker_app;
grant select, insert, update, delete                  on rate_limit       to second_marker_app;
grant select, insert                                  on assignment       to second_marker_app;
grant select, insert                                  on rubric_line      to second_marker_app;
grant select, insert, update (status)                 on submission       to second_marker_app;
grant select, insert, update (submitted_at, total)    on mark             to second_marker_app;
grant select, insert, update (points, comment)        on mark_line        to second_marker_app;
grant select, insert                                  on final_mark       to second_marker_app;
grant select, insert                                  on mark_event       to second_marker_app;
grant select, insert, update, delete                  on import           to second_marker_app;
grant select, insert, delete                          on import_chunk     to second_marker_app;
grant select, insert                                  on import_rejection to second_marker_app;

-- Down Migration

-- The role stays, because another database on this server may use it. It keeps no rights here.
revoke all on all tables in schema public from second_marker_app;
revoke usage on schema public from second_marker_app;
create table login_attempt (
  id         bigint generated always as identity primary key,
  email      text not null,
  ip         text not null,
  created_at timestamptz not null default now()
);
create index login_attempt_email on login_attempt (email, created_at);
create index login_attempt_ip on login_attempt (ip, created_at);
drop table rate_limit, account_link;
delete from app_user where password_hash is null;
alter table app_user alter column password_hash set not null;
