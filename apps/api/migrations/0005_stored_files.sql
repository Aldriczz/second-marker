-- Up Migration

-- One row for each file in the storage. The id is also its key there. A row is written before the
-- upload starts, so a file that arrives and is never used can be found and deleted.
create table stored_file (
  id            uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references assignment (id),
  -- Null for a list of submissions to import.
  submission_id uuid references submission (id),
  created_by    uuid not null references app_user (id),
  file_name     text,
  content_type  text not null,
  byte_size     int not null check (byte_size > 0),
  state         text not null default 'uploading' check (state in ('uploading', 'used', 'unused')),
  created_at    timestamptz not null default now()
);
create unique index stored_file_submission on stored_file (submission_id) where state = 'used';
create index stored_file_to_delete on stored_file (created_at) where state <> 'used';

alter table import add column file_id uuid references stored_file (id) on delete set null;
-- The pieces of a file were in the database until now. What is not finished cannot go on.
delete from import where status = 'uploading';
update import
set status = 'failed', finished_at = now(), message = 'The application was updated during the import. Import the file again.'
where status in ('queued', 'running');
alter table import drop constraint import_status_check;
alter table import alter column status set default 'queued';
alter table import add constraint import_status_check check (status in ('queued', 'running', 'finished', 'failed'));
drop table import_chunk;

grant select, insert, update (state, content_type), delete on stored_file to second_marker_app;

-- Down Migration

create table import_chunk (
  import_id uuid not null references import (id) on delete cascade,
  position  int not null,
  data      bytea not null,
  primary key (import_id, position)
);
grant select, insert, delete on import_chunk to second_marker_app;
alter table import drop constraint import_status_check;
alter table import add constraint import_status_check
  check (status in ('uploading', 'queued', 'running', 'finished', 'failed'));
alter table import alter column status set default 'uploading';
alter table import drop column file_id;
drop table stored_file;
