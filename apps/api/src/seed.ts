// Fills an empty database with invented data. It goes through the services, so the demo obeys the
// same rules and leaves the same history as real use.
import { createApp } from './app.ts';
import { AllocationService } from './allocation/allocation.service.ts';
import { AssignmentsService } from './assignments/assignments.service.ts';
import { hashPassword } from './auth/password.ts';
import type { MarkLine, Role, RubricLine } from './contract.ts';
import { toCsv } from './csv.ts';
import { Db } from './db.ts';
import { Storage } from './files/storage.ts';
import { ImportRunner } from './import/import.runner.ts';
import { ImportService } from './import/import.service.ts';
import { MarkingService } from './marking/marking.service.ts';
import { JobQueue } from './queue.ts';
import * as data from './seed-data.ts';

// A fixed sequence instead of Math.random, so every demo and every screenshot has the same data.
let state = 7;
function random(): number {
  state = (state * 48271) % 2147483647;
  return state / 2147483647;
}

const app = await createApp({ logger: ['error', 'warn'] });
await app.init();
const db = app.get(Db);
const assignments = app.get(AssignmentsService);
const marking = app.get(MarkingService);

const [existing] = await db.rows('select 1 from app_user limit 1');
if (existing) throw new Error('The database already has accounts, so the demo data was not added.');

// The allocation sorts by id, so random ids would give every demo other pairs, and other results.
const fixedId = (number: number) => `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`;

const passwordHash = await hashPassword(data.DEMO_PASSWORD);
let users = 0;
async function addUser(user: { email: string; name: string }, role: Role): Promise<string> {
  const id = fixedId(++users);
  await db.rows('insert into app_user (id, email, name, role, password_hash) values ($1, $2, $3, $4, $5)', [
    id,
    user.email,
    user.name,
    role,
    passwordHash,
  ]);
  return id;
}

const coordinatorId = await addUser(data.COORDINATOR, 'coordinator');
const markers: { id: string; leaning: number }[] = [];
const midtermMarkers: { id: string; leaning: number; scatter: number }[] = [];
for (const marker of data.MARKERS) {
  const id = await addUser(marker, 'marker');
  markers.push({ id, leaning: marker.leaning });
  midtermMarkers.push({ id, ...data.MIDTERM_HABITS[marker.email]! });
}
for (const marker of data.MORE_MARKERS) {
  midtermMarkers.push({ id: await addUser(marker, 'marker'), ...data.MIDTERM_HABITS[marker.email]! });
}

/** Points for every line. Quality runs from 0 to 1, and a leaning is spread over the lines. */
function inventLines(rubric: RubricLine[], quality: number, leaning: number): MarkLine[] {
  const maxTotal = rubric.reduce((total, line) => total + line.maxPoints, 0);
  return rubric.map((line, index) => {
    const share = quality + leaning / maxTotal + (random() - 0.5) * 0.24;
    const ratio = Math.min(1, Math.max(0.2, share));
    const comment = data.COMMENTS[index]![ratio < 0.55 ? 0 : ratio < 0.8 ? 1 : 2];
    return { rubricLineId: line.id, points: Math.round(ratio * line.maxPoints * 2) / 2, comment };
  });
}

const { id: reportId } = await assignments.create(coordinatorId, data.REPORT);
const { rubric } = await assignments.detail(coordinatorId, reportId, { search: '', page: 1 });

const SUBMISSIONS = 36;
const FEATURED_INDEX = 14;
let settled = 0;
for (let number = 1; number <= SUBMISSIONS; number++) {
  const featured = number === FEATURED_INDEX;
  const { id } = await assignments.addSubmission(coordinatorId, reportId, {
    reference: `S-${String(number).padStart(3, '0')}`,
    work: featured ? data.FEATURED.work : data.ANSWERS[number % data.ANSWERS.length]!,
  });
  if (number > 33) continue;

  // Every pair of markers meets, so one strict marker shows up against all the others.
  const first = featured ? markers[0]! : markers[number % markers.length]!;
  const second = featured
    ? markers[1]!
    : markers[(number + 1 + (Math.floor(number / 5) % 4)) % markers.length]!;
  await assignments.allocate(coordinatorId, reportId, {
    submissionIds: [id],
    markerIds: [first.id, second.id],
  });

  if (featured) {
    for (const [index, marker] of [first, second].entries()) {
      const mark = data.FEATURED.marks[index]!;
      const lines = rubric.map((line, position) => ({
        rubricLineId: line.id,
        points: mark.points[position]!,
        comment: mark.comments[position]!,
      }));
      const hasDraft = index === 0;
      if (hasDraft) {
        // A first draft with another value, so that the history has a change to show.
        const draft = lines.map((line, position) => (position === 2 ? { ...line, points: 20 } : line));
        await marking.saveDraft(marker.id, id, { version: 0, lines: draft });
      }
      await marking.submit(marker.id, id, { version: hasDraft ? 1 : 0, lines });
    }
    continue;
  }

  const quality = 0.5 + random() * 0.42;
  const firstLines = inventLines(rubric, quality, first.leaning);
  const secondLines = inventLines(rubric, quality, second.leaning);
  if (number > 30) {
    const lines = firstLines.map((line, i) => (i > 2 ? { ...line, points: null, comment: '' } : line));
    await marking.saveDraft(first.id, id, { version: 0, lines });
    continue;
  }
  await marking.submit(first.id, id, { version: 0, lines: firstLines });
  if (number > 26) continue;
  const { outcome } = await marking.submit(second.id, id, { version: 0, lines: secondLines });

  if (outcome === 'review' && settled < data.REASONS.length) {
    const totals = [firstLines, secondLines].map((lines) =>
      lines.reduce((sum, line) => sum + line.points!, 0),
    );
    // The coordinator lands somewhere between the two marks, on a half point.
    const between = Math.min(...totals) + Math.abs(totals[0]! - totals[1]!) * (0.3 + random() * 0.4);
    await marking.settle(coordinatorId, id, {
      points: Math.round(between * 2) / 2,
      reason: data.REASONS[settled]!,
    });
    settled++;
    if (settled === 1) await correctOne(id, Math.round(between * 2) / 2);
  }
}
await addSameTotal(`S-${String(SUBMISSIONS + 1).padStart(3, '0')}`);

async function correctOne(submissionId: string, previousPoints: number): Promise<void> {
  await marking.correct(coordinatorId, submissionId, {
    previousPoints,
    points: previousPoints + 2.5,
    reason: 'The last page was missing from the copy that was marked. With it, the conclusion is complete.',
  });
}

/** Two marks with one total that disagree about the first two lines. Only the line tolerance finds them. */
async function addSameTotal(reference: string): Promise<void> {
  const { id } = await assignments.addSubmission(coordinatorId, reportId, { reference, work: data.ANSWERS[0]! });
  const pair = [markers[2]!, markers[3]!] as const;
  await assignments.allocate(coordinatorId, reportId, { submissionIds: [id], markerIds: [pair[0].id, pair[1].id] });
  // 0 is weak, 1 is in the middle and 2 is good. The first two lines have the same maximum.
  for (const [marker, levels] of [[pair[0], [2, 0]], [pair[1], [0, 2]]] as const) {
    const lines = rubric.map((line, position) => {
      const level = levels[position] ?? 1;
      const points = Math.round(line.maxPoints * [0.2, 0.6, 0.9][level]!);
      return { rubricLineId: line.id, points, comment: data.COMMENTS[position]![level] };
    });
    await marking.submit(marker.id, id, { version: 0, lines });
  }
}

const { id: exerciseId } = await assignments.create(coordinatorId, data.EXERCISE);
for (let number = 1; number <= 4; number++) {
  await assignments.addSubmission(coordinatorId, exerciseId, {
    reference: `W-${String(number).padStart(3, '0')}`,
    work: data.EXERCISE_ANSWER,
  });
}

await seedMidterm();
await spreadOverDays();
await app.close();
console.log(`Demo data added. Every demo account uses the password "${data.DEMO_PASSWORD}".`);

/** 240 submissions from a file, marked by eight people, and 43 more that nobody has yet. */
async function seedMidterm(): Promise<void> {
  const imports = app.get(ImportService);
  const allocation = app.get(AllocationService);
  const runner = new ImportRunner(db, app.get(JobQueue), app.get(Storage));
  const { id } = await assignments.create(coordinatorId, data.MIDTERM);

  async function importFile(name: string, rows: string[][]) {
    const file = new TextEncoder().encode(toCsv([['reference', 'work'], ...rows]));
    const upload = await imports.startUpload(coordinatorId, id, name, file.byteLength);
    const sent = await fetch(upload.url, { method: 'PUT', body: file, headers: { 'content-type': upload.contentType } });
    if (!sent.ok) throw new Error(`The file storage answered ${sent.status}`);
    const { id: importId } = await imports.create(coordinatorId, id, upload.id);
    // Here and not in the worker, because no worker runs yet. It finds the job done.
    await runner.run(importId);
  }
  const row = (number: number) => [
    `M-${String(number).padStart(3, '0')}`,
    data.MIDTERM_ANSWERS[number % data.MIDTERM_ANSWERS.length]!,
  ];
  const rows = (first: number, last: number) => Array.from({ length: last - first + 1 }, (_, n) => row(first + n));

  await importFile('midterm-group-a-to-f.csv', rows(1, 240));
  for (let number = 1; number <= 240; number++) {
    await db.rows('update submission set id = $1 where assignment_id = $2 and reference = $3', [
      fixedId(number),
      id,
      row(number)[0],
    ]);
  }
  const markerIds = midtermMarkers.map((marker) => marker.id);
  // A fixed seed, for the same reason as above.
  const { hash } = await allocation.preview(coordinatorId, id, markerIds, 11);
  await allocation.confirm(coordinatorId, id, { markerIds, seed: 11, hash });

  const view = await assignments.detail(coordinatorId, id, { search: '', page: 1 });
  const marks = await db.rows<{ submission_id: string; reference: string; marker_ids: string[] }>(
    `select s.id as submission_id, s.reference, array_agg(m.marker_id order by m.position) as marker_ids
     from submission s join mark m on m.submission_id = s.id
     where s.assignment_id = $1 group by s.id order by s.reference`,
    [id],
  );
  const settled: string[] = [];
  for (const [index, mark] of marks.entries()) {
    const quality = Math.min(0.95, 0.52 + random() * 0.4);
    let waiting = 0;
    for (const [position, markerId] of mark.marker_ids.entries()) {
      const marker = midtermMarkers.find((entry) => entry.id === markerId)!;
      const offset = marker.leaning + marker.scatter * bell();
      // The last 24 are still being marked.
      if (index >= 216 + position * 6 && position === 1) continue;
      if (index >= 230) continue;
      const lines = spreadTotal(view.rubric, quality * view.maxTotal + offset);
      const { outcome } = await marking.submit(marker.id, mark.submission_id, { version: 0, lines });
      if (outcome === 'review') waiting = lines.reduce((sum, line) => sum + line.points!, 0);
    }
    if (waiting > 0 && settled.length < 24) {
      const { marks: both } = await marking.comparison({ ...data.COORDINATOR, id: coordinatorId, role: 'coordinator' }, mark.submission_id);
      const middle = (both[0]!.total + both[1]!.total) / 2;
      await marking.settle(coordinatorId, mark.submission_id, {
        points: Math.round((middle + bell() * 2) * 2) / 2,
        reason: data.REASONS[settled.length % data.REASONS.length]!,
      });
      settled.push(mark.submission_id);
    }
  }

  // A second file, with the mistakes that such files have.
  const late = rows(241, 288);
  late[6] = ['M-118', late[6]![1]!];
  late[13] = [late[13]![0]!, ''];
  late[14] = ['', late[14]![1]!];
  late[31] = ['M-250', late[31]![1]!];
  late[40] = [late[40]![0]!, ' '];
  await importFile('midterm-late-submissions.csv', late);
}

/** A random number that is usually near 0 and rarely beyond 2, the sum of many small influences. */
function bell(): number {
  let sum = -6;
  for (let n = 0; n < 12; n++) sum += random();
  return sum;
}

/** Half points on every line that add up to the wanted total, as close as the maxima allow. */
function spreadTotal(rubric: RubricLine[], wanted: number): MarkLine[] {
  const maxTotal = rubric.reduce((total, line) => total + line.maxPoints, 0);
  let left = Math.round(Math.min(maxTotal, Math.max(0, wanted)) * 2) / 2;
  let maxLeft = maxTotal;
  return rubric.map((line) => {
    const share = Math.round((left * line.maxPoints * 2) / maxLeft) / 2;
    const points = Math.min(line.maxPoints, share, left);
    left -= points;
    maxLeft -= line.maxPoints;
    return { rubricLineId: line.id, points, comment: '' };
  });
}

/**
 * Everything above happened in a few seconds. This spreads it over about seven working days before
 * today, from 09:00 in Jakarta. Only the seed switches the append-only trigger off.
 */
async function spreadOverDays(): Promise<void> {
  await db.transaction(async (client) => {
    await client.query('alter table mark_event disable trigger mark_event_append_only');
    await client.query(`
      with step as (
        select e.id, dense_rank() over (partition by s.assignment_id order by e.created_at desc) - 1 as back,
               s.assignment_id
        from mark_event e join submission s on s.id = e.submission_id
      ), pace as (
        select assignment_id, greatest(12, max(back) / 7 + 1) as per_day from step group by assignment_id
      )
      update mark_event e
      set created_at = (date_trunc('day', now() at time zone 'Asia/Jakarta')
                        - make_interval(days => 1 + (step.back / pace.per_day)::int)
                        + interval '16 hours 40 minutes'
                        - make_interval(mins => ((step.back % pace.per_day) * 38 * 12 / pace.per_day
                                                 + (step.back * 7) % 11)::int)) at time zone 'Asia/Jakarta'
      from step join pace using (assignment_id) where step.id = e.id`);
    await client.query('alter table mark_event enable trigger mark_event_append_only');
    await client.query(`
      update final_mark f set decided_at = (
        select max(e.created_at) from mark_event e
        where e.submission_id = f.submission_id and e.kind in ('averaged', 'settled', 'corrected')
      )`);
    await client.query(`
      update import i set created_at = day.start, finished_at = day.start + interval '2 seconds'
      from (select id, (date_trunc('day', now() at time zone 'Asia/Jakarta')
                        - make_interval(days => case when added_rows = 240 then 10 else 1 end)
                        + interval '10 hours 15 minutes') at time zone 'Asia/Jakarta' as start from import) day
      where day.id = i.id`);
  });
}
