import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Logger } from '@nestjs/common';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MailRunner } from '../src/accounts/mail.runner.ts';
import { Limits } from '../src/auth/limits.ts';
import { Mailer } from '../src/mailer.ts';
import { JobQueue, type MailJob } from '../src/queue.ts';
import { eventually, ownDatabase, PASSWORD, TestApi, type TestUser } from './helpers.ts';

const NEW_PASSWORD = 'three small green boats';
let api: TestApi;
let outbox: string;
let coordinator: TestUser;

beforeAll(async () => {
  await ownDatabase('accounts_test');
  outbox = await mkdtemp(join(tmpdir(), 'second-marker-outbox-'));
  process.env.MAIL_OUTBOX = outbox;
  process.env.APP_URL = 'https://marks.example.com';
  api = await TestApi.start();
});
afterAll(async () => {
  await api.stop();
  await rm(outbox, { recursive: true });
});
beforeEach(async () => {
  coordinator = await api.user('coordinator');
});

const jobs = () => api.db.rows<{ data: MailJob }>(`select data from pgboss.job where name = 'mail' order by created_on`);

/** Does the work of the worker, and returns the texts of the mails. */
async function sendMails(): Promise<string[]> {
  const runner = new MailRunner(api.db, new Mailer());
  for (const { data } of await jobs()) await runner.run(data);
  await api.db.rows(`delete from pgboss.job where name = 'mail'`);
  const names = (await readdir(outbox)).sort();
  const mails = await Promise.all(names.map((name) => readFile(join(outbox, name), 'utf8')));
  await Promise.all(names.map((name) => rm(join(outbox, name))));
  return mails;
}
const tokenIn = (mail: string | undefined) => /https:\/\/marks\.example\.com\/set-password#(\S+)/.exec(mail ?? '')![1]!;
const newAddress = () => `${crypto.randomUUID()}@example.com`;
const askForReset = (email: string) => api.post('/api/auth/password-reset-requests', undefined, { email });
const useLink = (token: string, password = NEW_PASSWORD) =>
  api.post('/api/auth/password-resets', undefined, { token, password });
const login = (email: string, password: string) => api.post('/api/auth/login', undefined, { email, password });

describe('an invitation', () => {
  const invite = (email: string) =>
    api.post('/api/people', coordinator, { name: 'Sari Dewi', email: email.toUpperCase(), role: 'marker' });

  it('makes an account that works after its owner has chosen a password', async () => {
    const email = newAddress();
    const { body } = await invite(email).expect(201);
    await login(email, '').expect(400);
    await login(email, NEW_PASSWORD).expect(401);
    const [mail] = await sendMails();
    expect(mail).toContain(`To: ${email}`);
    const people = await api.get('/api/people', coordinator).expect(200);
    expect(people.body).toContainEqual({ id: body.id, name: 'Sari Dewi', email, role: 'marker', state: 'invited' });

    await useLink(tokenIn(mail)).expect(204);
    await login(email, NEW_PASSWORD).expect(200);
    const after = await api.get('/api/people', coordinator).expect(200);
    expect(after.body).toContainEqual({ id: body.id, name: 'Sari Dewi', email, role: 'marker', state: 'active' });
    await sendMails();
  });

  it('can be sent again until it is accepted, and only the newest link works', async () => {
    const email = newAddress();
    const { body } = await invite(email).expect(201);
    const [first] = await sendMails();
    await api.post(`/api/people/${body.id}/invitation`, coordinator).expect(204);
    const [second] = await sendMails();
    await useLink(tokenIn(first)).expect(410);
    await useLink(tokenIn(second)).expect(204);
    await api.post(`/api/people/${body.id}/invitation`, coordinator).expect(409);
    await sendMails();
  });

  it('keeps its seven days when the person asks for a new password before accepting it', async () => {
    const email = newAddress();
    const { body } = await invite(email).expect(201);
    await sendMails();
    await askForReset(email).expect(204);
    const [mail] = await sendMails();
    expect(mail).toContain('for seven days');
    const [link] = await api.db.rows<{ days: number }>(
      `select extract(epoch from expires_at - now())::float8 / 86400 as days from account_link where user_id = $1`,
      [body.id],
    );
    expect(link!.days).toBeGreaterThan(6.9);
    await useLink(tokenIn(mail)).expect(204);
    await sendMails();
  });

  it('is refused for an address that has an account, and leaves nothing behind', async () => {
    await invite(coordinator.email).expect(409);
    expect(await jobs()).toEqual([]);
  });
});

describe('a link for a new password', () => {
  it('gives the same answer for an unknown address, and sends nothing', async () => {
    const known = await askForReset(coordinator.email).expect(204);
    const unknown = await askForReset(newAddress()).expect(204);
    const visible = ({ status, text }: { status: number; text: string }) => ({ status, text });
    expect(visible(known)).toEqual(visible(unknown));
    // Both were stored in the same way. Only the worker finds out who exists.
    expect(await jobs()).toHaveLength(2);
    expect(await sendMails()).toHaveLength(1);
  });

  it('works once, also when it is used twice at the same moment, and ends every session', async () => {
    await askForReset(coordinator.email).expect(204);
    const [mail] = await sendMails();
    const token = tokenIn(mail);
    const answers = await Promise.all([1, 2, 3].map(() => useLink(token)));
    expect(answers.map((answer) => answer.status).sort()).toEqual([204, 410, 410]);
    await api.get('/api/auth/me', coordinator).expect(401);
    await login(coordinator.email, PASSWORD).expect(401);
    await login(coordinator.email, NEW_PASSWORD).expect(200);
    const [notice] = await sendMails();
    expect(notice).toContain('Your password was changed');
    expect(notice).not.toContain('#');
  });

  it('does not work after its time, and an old link does not after a new mail', async () => {
    await askForReset(coordinator.email).expect(204);
    const [mail] = await sendMails();
    await api.db.rows(`update account_link set expires_at = now() - interval '1 second' where user_id = $1`, [
      coordinator.id,
    ]);
    const expired = await useLink(tokenIn(mail)).expect(410);
    const invented = await useLink('invented').expect(410);
    expect(expired.body).toEqual(invented.body);
  });

  it('is never stored in plain text', async () => {
    await askForReset(coordinator.email).expect(204);
    const queued = JSON.stringify(await jobs());
    const [mail] = await sendMails();
    expect(queued).not.toContain('token');
    const [stored] = await api.db.rows('select token_hash from account_link where user_id = $1', [coordinator.id]);
    expect(stored!.token_hash).not.toBe(tokenIn(mail));
  });

  it('is sent once when somebody asks again and again', async () => {
    for (let i = 0; i < 4; i++) await askForReset(coordinator.email).expect(204);
    // Two when the five minutes of the queue end between the requests.
    expect((await sendMails()).length).toBeLessThanOrEqual(2);
  });

  it('needs a password of 15 characters, and stays usable after a short one', async () => {
    await askForReset(coordinator.email).expect(204);
    const [mail] = await sendMails();
    await useLink(tokenIn(mail), 'too short').expect(400);
    await useLink(tokenIn(mail)).expect(204);
    await sendMails();
  });
});

/** Uses a reset link at the last step of a password check, so after the old password was accepted. */
async function resetDuringTheNextCheck(password: string) {
  await askForReset(coordinator.email).expect(204);
  const [mail] = await sendMails();
  vi.spyOn(api.app.get(Limits), 'giveBack').mockImplementationOnce(async () => {
    await useLink(tokenIn(mail), password).expect(204);
  });
}
const sessions = () => api.db.rows('select 1 from session where user_id = $1', [coordinator.id]);

describe('a reset in the middle of something else', () => {
  it('stops a sign-in that has already checked the old password', async () => {
    await resetDuringTheNextCheck(NEW_PASSWORD);
    await login(coordinator.email, PASSWORD).expect(401);
    expect(await sessions()).toEqual([]);
    await sendMails();
  });

  it('makes a sign-in wait until the new password is stored', async () => {
    const reset = await api.owner.connect();
    await reset.query('begin');
    await reset.query(`update app_user set password_hash = 'another one' where id = $1`, [coordinator.id]);
    await reset.query('delete from session where user_id = $1', [coordinator.id]);
    const answer = login(coordinator.email, PASSWORD).then((response) => response.status);
    try {
      await eventually(async () => {
        const [row] = await api.db.rows<{ blocked: number }>(
          `select count(*)::int as blocked from pg_stat_activity
           where datname = current_database() and cardinality(pg_blocking_pids(pid)) > 0`,
        );
        return row!.blocked === 1;
      }, 'a sign-in that waits');
    } finally {
      await reset.query('commit');
      reset.release();
    }
    expect(await answer).toBe(401);
    expect(await sessions()).toEqual([]);
  });

  it('is not overwritten by a change that has already checked the old password', async () => {
    await resetDuringTheNextCheck('the password from the link');
    const body = { current: PASSWORD, password: NEW_PASSWORD };
    await api.post('/api/auth/password', coordinator, body).expect(409);
    await login(coordinator.email, NEW_PASSWORD).expect(401);
    await login(coordinator.email, 'the password from the link').expect(200);
    await sendMails();
  });
});

describe('changing the password', () => {
  const change = (user: TestUser, current: string) =>
    api.post('/api/auth/password', user, { current, password: NEW_PASSWORD });

  it('keeps this session and ends the others', async () => {
    const other = await login(coordinator.email, PASSWORD).expect(200);
    const otherSession = { ...coordinator, cookie: String(other.headers['set-cookie']).split(';')[0]! };
    await change(coordinator, PASSWORD).expect(204);
    await api.get('/api/auth/me', coordinator).expect(200);
    await api.get('/api/auth/me', otherSession).expect(401);
    await login(coordinator.email, NEW_PASSWORD).expect(200);
    await sendMails();
  });

  it('needs the present password, and wrong ones count like a failed sign-in', async () => {
    for (let i = 0; i < 5; i++) await change(coordinator, 'wrong').expect(403);
    await change(coordinator, PASSWORD).expect(429);
    await login(coordinator.email, PASSWORD).expect(429);
  });
});

it('logs a mail that is given up, without the address, and not the tries before', async () => {
  const errors = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  const worker = await TestApi.start();
  try {
    let tries = 0;
    await worker.app.get(JobQueue).workMails(() => {
      tries++;
      return Promise.reject(Object.assign(new Error(`550 no mailbox ${coordinator.email}`), { code: 'EENVELOPE' }));
    });
    await askForReset(coordinator.email).expect(204);
    await eventually(() => tries === 1, 'the first try');
    await eventually(async () => {
      // The next try is the last one, and does not wait.
      const due = await api.owner.query(
        `update pgboss.job set start_after = now(), retry_limit = retry_count + 1 where name = 'mail' and state = 'retry'`,
      );
      return due.rowCount === 1;
    }, 'the job to go back');
    expect(errors).not.toHaveBeenCalled();
    await eventually(() => tries === 2 && errors.mock.calls.length > 0, 'the line in the log');
    expect(errors.mock.calls).toEqual([['A job of the queue "mail" was given up: EENVELOPE']]);
  } finally {
    await worker.stop();
    errors.mockRestore();
    await api.db.rows(`delete from pgboss.job where name = 'mail'`);
  }
});

it('sends through a mail server when one is named', async () => {
  let received = '';
  // The few words of SMTP that a client needs to hear.
  const server = createServer((socket) => {
    let isData = false;
    socket.write('220 test\r\n');
    socket.on('data', (part) => {
      const text = part.toString();
      received += text;
      if (isData && text.endsWith('\r\n.\r\n')) isData = false;
      else if (isData) return;
      if (text.startsWith('DATA')) isData = true;
      if (text.startsWith('QUIT')) socket.end('221 bye\r\n');
      else socket.write(isData ? '354 go on\r\n' : '250 ok\r\n');
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  process.env.SMTP_URL = `smtp://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    await new Mailer().send('sari@example.com', 'Hello', 'A short text');
  } finally {
    delete process.env.SMTP_URL;
    server.close();
  }
  expect(received).toContain('RCPT TO:<sari@example.com>');
  expect(received).toContain('A short text');
});
