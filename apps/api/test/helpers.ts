import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { NestApplicationOptions } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import pg from 'pg';
import request from 'supertest';
import { createApp } from '../src/app.ts';
import { hashPassword } from '../src/auth/password.ts';
import { SESSION_COOKIE, AuthService } from '../src/auth/auth.service.ts';
import type { AssignmentDetail, LiveEvent, Role, Upload } from '../src/contract.ts';
import { Db } from '../src/db.ts';
import { LiveService } from '../src/live/live.service.ts';
import { migrate } from '../src/migrate.ts';

export const PASSWORD = 'correct horse battery';
const passwordHash = await hashPassword(PASSWORD);

/** The owner of the tables, to arrange what the API itself is not allowed to do. */
export const ownerConfig = () => ({ user: process.env.OWNER_USER, password: process.env.OWNER_PASSWORD });

/** For a file whose jobs must not reach the worker of another file. Call it before TestApi.start(). */
export async function ownDatabase(name: string): Promise<void> {
  const server = new pg.Client(ownerConfig());
  await server.connect();
  await server.query(`create database ${name}`);
  await server.end();
  const { PGUSER, PGPASSWORD } = process.env;
  Object.assign(process.env, {
    PGDATABASE: name,
    PGUSER: process.env.OWNER_USER,
    PGPASSWORD: process.env.OWNER_PASSWORD,
  });
  await migrate();
  Object.assign(process.env, { PGUSER, PGPASSWORD });
}

export interface TestUser {
  id: string;
  email: string;
  name: string;
  cookie: string;
}

export interface TestSubmission {
  assignment: AssignmentDetail;
  submissionId: string;
  /** A full set of lines whose points add up to the total. */
  lines: (total: number, comment?: string) => { rubricLineId: string; points: number | null; comment: string }[];
}

export class TestApi {
  readonly owner = new pg.Pool({ ...ownerConfig(), max: 2 });

  private constructor(
    readonly app: NestExpressApplication,
    readonly db: Db,
  ) {}

  static async start(options: NestApplicationOptions = { logger: false }): Promise<TestApi> {
    const app = await createApp(options);
    await app.listen(0, '127.0.0.1');
    await eventually(() => app.get(LiveService).isLive.value, 'the live updates');
    return new TestApi(app, app.get(Db));
  }

  async stop() {
    await this.owner.end();
    await this.app.close();
  }

  /** Holds the row of a submission until two requests wait for it, so that they really meet. */
  async whileBothWaitFor<Answers>(submissionId: string, requests: () => Promise<Answers>): Promise<Answers> {
    const blocker = await this.owner.connect();
    await blocker.query('begin');
    await blocker.query('select 1 from submission where id = $1 for update', [submissionId]);
    const answers = requests();
    try {
      await eventually(async () => {
        const [row] = await this.db.rows<{ blocked: number }>(
          `select count(*)::int as blocked from pg_stat_activity
           where datname = current_database() and cardinality(pg_blocking_pids(pid)) > 0`,
        );
        return row!.blocked >= 2;
      }, 'two requests that wait');
    } finally {
      await blocker.query('commit');
      blocker.release();
    }
    return answers;
  }

  get(path: string, user?: TestUser) {
    return this.send('get', path, user);
  }
  post(path: string, user?: TestUser, body?: object) {
    return this.send('post', path, user).send(body);
  }
  put(path: string, user?: TestUser, body?: object) {
    return this.send('put', path, user).send(body);
  }

  send(method: 'get' | 'post' | 'put', path: string, user?: TestUser) {
    const call = request(this.app.getHttpServer())[method](path);
    return user ? call.set('Cookie', user.cookie) : call;
  }

  async user(role: Role, name = `Test ${role}`): Promise<TestUser> {
    const email = `${randomUUID()}@example.com`;
    const [row] = await this.db.rows<{ id: string }>(
      'insert into app_user (email, name, role, password_hash) values ($1, $2, $3, $4) returning id',
      [email, name, role, passwordHash],
    );
    const token = await this.app.get(AuthService).createSession(row!.id, passwordHash);
    return { id: row!.id, email, name, cookie: `${SESSION_COOKIE}=${token}` };
  }

  /** An assignment out of 100 (60 + 40) with a tolerance of 8 and one submission. */
  async submission(
    coordinator: TestUser,
    markers?: [TestUser, TestUser],
    lineTolerance: number | null = null,
  ): Promise<TestSubmission> {
    const created = await this.post('/api/assignments', coordinator, {
      course: 'Databases',
      title: 'Report',
      tolerance: 8,
      lineTolerance,
      rubric: [
        { title: 'Design', guidance: '', maxPoints: 60 },
        { title: 'Writing', guidance: '', maxPoints: 40 },
      ],
    }).expect(201);
    const assignmentId: string = created.body.id;
    const added = await this.post(`/api/assignments/${assignmentId}/submissions`, coordinator, {
      reference: 'S-001',
      work: 'An invented answer.',
    }).expect(201);
    const submissionId: string = added.body.id;
    if (markers) {
      await this.post(`/api/assignments/${assignmentId}/allocations`, coordinator, {
        submissionIds: [submissionId],
        markerIds: markers.map((marker) => marker.id),
      }).expect(204);
    }
    const detail = await this.get(`/api/assignments/${assignmentId}`, coordinator).expect(200);
    const assignment = detail.body as AssignmentDetail;
    const [design, writing] = assignment.rubric;
    return {
      assignment,
      submissionId,
      lines: (total, comment = '') => [
        { rubricLineId: design!.id, points: Math.min(total, 60), comment },
        { rubricLineId: writing!.id, points: Math.max(total - 60, 0), comment: '' },
      ],
    };
  }

  submit(submission: TestSubmission, marker: TestUser, total: number, comment = '', version = 0) {
    return this.post(`/api/submissions/${submission.submissionId}/mark/submit`, marker, {
      version,
      lines: submission.lines(total, comment),
    });
  }
}

/** Sends a file to its signed address, as a browser does. */
export async function sendFile(upload: Upload, body: string | Uint8Array, type = upload.contentType): Promise<void> {
  const response = await fetch(upload.url, {
    method: 'PUT',
    body: body as Uint8Array<ArrayBuffer>,
    headers: { 'content-type': type },
  });
  if (!response.ok) throw new Error(`The storage answered ${response.status}`);
}

/** Reads /api/events as a browser does, and keeps every event with its text. */
export class Listener {
  readonly events: LiveEvent[] = [];
  text = '';
  isOpen = true;

  private constructor(private readonly controller: AbortController) {}

  static async open(api: TestApi, user: TestUser): Promise<Listener> {
    const { port } = api.app.getHttpServer().address() as AddressInfo;
    const controller = new AbortController();
    const response = await fetch(`http://127.0.0.1:${port}/api/events`, {
      headers: { cookie: user.cookie },
      signal: controller.signal,
    });
    if (response.status !== 200) throw new Error(`Events answered ${response.status}`);
    const listener = new Listener(controller);
    void listener.read(response.body!);
    // The first message is always "refresh". After it, the listener misses nothing.
    await listener.waitFor((event) => event.type === 'refresh');
    listener.events.length = 0;
    return listener;
  }

  private async read(body: ReadableStream<Uint8Array>) {
    const decoder = new TextDecoder();
    let rest = '';
    try {
      for await (const part of body) {
        const text = decoder.decode(part, { stream: true });
        this.text += text;
        rest += text;
        const messages = rest.split('\n\n');
        rest = messages.pop()!;
        for (const message of messages) {
          const data = message.split('\n').find((line) => line.startsWith('data: {'));
          if (data) this.events.push(JSON.parse(data.slice(6)) as LiveEvent);
        }
      }
    } catch {
      // close() ends the request in the middle.
    }
    this.isOpen = false;
  }

  async waitFor(match: (event: LiveEvent) => boolean): Promise<void> {
    await eventually(() => this.events.some(match), 'the event');
  }

  close() {
    this.controller.abort();
  }
}

export async function eventually(condition: () => boolean | Promise<boolean>, what: string): Promise<void> {
  const end = Date.now() + 10_000;
  while (!(await condition())) {
    if (Date.now() > end) throw new Error(`Waited 10 seconds for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}
