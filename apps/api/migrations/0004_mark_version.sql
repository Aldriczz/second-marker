-- Up Migration

-- Goes up with every save. A save names the version it started from, so an older tab cannot
-- overwrite a newer one without noticing.
alter table mark add column version int not null default 0;
grant update (version) on mark to second_marker_app;

-- Down Migration

alter table mark drop column version;
