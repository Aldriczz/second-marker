-- Up Migration

-- In percent of the maximum of a line. Null looks at the total only, which is the rule that the
-- assignments of before were marked with.
alter table assignment add column line_tolerance smallint check (line_tolerance between 1 and 100);

alter table mark_event drop constraint mark_event_kind_check;
alter table mark_event add constraint mark_event_kind_check check (kind in
  ('allocated', 'points_changed', 'mark_submitted', 'averaged', 'review_opened', 'settled', 'corrected'));

grant update (points, method, reason, decided_by, decided_at) on final_mark to second_marker_app;

-- A final mark changes only together with its entry in the history. now() is the start of the
-- transaction, so an older entry with the same points does not count.
create function require_correction() returns trigger language plpgsql as $$
begin
  if not exists (
    select 1 from mark_event
    where submission_id = new.submission_id and kind = 'corrected' and created_at = now()
      and old_points = old.points and new_points = new.points
  ) then
    raise exception 'a final mark cannot change without a correction in the history';
  end if;
  return new;
end
$$;

create trigger final_mark_correction
  before update on final_mark
  for each row when (old.points is distinct from new.points)
  execute function require_correction();

-- Down Migration

drop trigger final_mark_correction on final_mark;
drop function require_correction();
revoke update (points, method, reason, decided_by, decided_at) on final_mark from second_marker_app;
alter table mark_event drop constraint mark_event_kind_check;
alter table mark_event add constraint mark_event_kind_check check (kind in
  ('allocated', 'points_changed', 'mark_submitted', 'averaged', 'review_opened', 'settled'));
alter table assignment drop column line_tolerance;
