-- Up Migration

-- A submitted mark never changes, so its total can be stored once. Lists and the analysis read it
-- instead of adding up the lines of thousands of marks each time.
alter table mark add column total numeric(6, 2);
update mark m
set total = (select sum(l.points) from mark_line l where l.mark_id = m.id)
where m.submitted_at is not null;
alter table mark add constraint mark_total_when_submitted check ((submitted_at is null) = (total is null));

create index submission_status on submission (assignment_id, status, reference);

create table import (
  id             uuid primary key default gen_random_uuid(),
  assignment_id  uuid not null references assignment (id) on delete cascade,
  created_by     uuid not null references app_user (id),
  file_name      text not null,
  status         text not null default 'uploading'
                 check (status in ('uploading', 'queued', 'running', 'finished', 'failed')),
  total_rows     int not null default 0,
  -- Everything up to this row is stored. A worker that takes over continues after it.
  processed_rows int not null default 0 check (processed_rows <= total_rows),
  added_rows     int not null default 0 check (added_rows <= processed_rows),
  -- Starts since the last stored batch. A file that stops every worker must not be tried for ever.
  attempts       int not null default 0,
  message        text,
  created_at     timestamptz not null default now(),
  finished_at    timestamptz
);
create index import_assignment on import (assignment_id, created_at);

-- The uploaded file in pieces, deleted when the import ends.
create table import_chunk (
  import_id uuid not null references import (id) on delete cascade,
  position  int not null,
  data      bytea not null,
  primary key (import_id, position)
);

create table import_rejection (
  import_id  uuid not null references import (id) on delete cascade,
  row_number int not null,
  reference  text not null,
  reason     text not null,
  primary key (import_id, row_number)
);

alter table submission add column import_id uuid references import (id) on delete set null;
create index submission_import on submission (import_id) where import_id is not null;

-- Down Migration

alter table submission drop column import_id;
drop table import_rejection, import_chunk, import;
drop index submission_status;
alter table mark drop column total;
