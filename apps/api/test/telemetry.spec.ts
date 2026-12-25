import { createServer, type Server } from 'node:http';
import { Logger } from '@nestjs/common';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { eventually, ownDatabase, TestApi, type TestUser } from './helpers.ts';
import { JobQueue } from '../src/queue.ts';
import { createLogger } from '../src/telemetry/logger.ts';
import { startTelemetry } from '../src/telemetry/telemetry.ts';
import { inSpan } from '../src/telemetry/tracing.ts';

interface SentSpan {
  name: string;
  traceId: string;
  spanId: string;
  parentSpanId?: string;
}

let collector: Server;
let api: TestApi;
let coordinator: TestUser;
let marker: TestUser;
let sent = '';
const spans: SentSpan[] = [];
const lines: string[] = [];
const METRICS_PORT = '39471';

beforeAll(async () => {
  await ownDatabase('telemetry_test');
  collector = createServer((request, response) => {
    let body = '';
    request.on('data', (part: Buffer) => (body += part.toString()));
    request.on('end', () => {
      sent += body;
      const { resourceSpans } = JSON.parse(body) as { resourceSpans: { scopeSpans: { spans: SentSpan[] }[] }[] };
      spans.push(...resourceSpans.flatMap((one) => one.scopeSpans.flatMap((scope) => scope.spans)));
      response.end('{}');
    });
  });
  await new Promise<void>((resolve) => collector.listen(0, '127.0.0.1', resolve));
  const { port } = collector.address() as { port: number };
  Object.assign(process.env, {
    OTEL_EXPORTER_OTLP_ENDPOINT: `http://127.0.0.1:${port}`,
    METRICS_PORT,
    LOG_FORMAT: 'json',
  });
  for (const stream of [process.stdout, process.stderr]) {
    vi.spyOn(stream, 'write').mockImplementation((text) => {
      lines.push(...String(text).split('\n').filter((line) => line.startsWith('{')));
      return true;
    });
  }
  startTelemetry('test');
  api = await TestApi.start({ logger: createLogger() });
  coordinator = await api.user('coordinator', 'Secret Person');
  marker = await api.user('marker', 'Hidden Marker');
});
afterAll(async () => {
  await api.stop();
  collector.close();
  vi.restoreAllMocks();
});

it('writes a trace, a metric and a log line for a request, and nothing about people or marks', async () => {
  const work = await api.submission(coordinator, [marker, await api.user('marker')]);
  await api.submit(work, marker, 73.5, 'A private comment').expect(200);
  await api.get(`/api/assignments/${work.assignment.id}?search=Budi`, coordinator).expect(200);
  await api.post('/api/auth/login', undefined, { email: marker.email, password: 'a wrong one' }).expect(401);

  await eventually(() => spans.some((span) => span.name === 'POST /api/auth/login'), 'the spans');
  const metrics = await (await fetch(`http://127.0.0.1:${METRICS_PORT}/metrics`)).text();
  const logs = lines.join('\n');
  expect(metrics).toContain('route="/api/submissions/:id/mark/submit",status="200"');
  const secrets = ['Secret Person', 'Hidden Marker', marker.email, '73.5', 'A private comment', 'Budi', 'S-001'];
  secrets.push('An invented answer', 'a wrong one', marker.cookie.split('=')[1]!);
  for (const [where, text] of Object.entries({ sent, metrics, logs })) {
    for (const secret of secrets) expect(text.includes(secret), `${secret} in the ${where}`).toBe(false);
  }

  const submit = spans.find((span) => span.name === 'POST /api/submissions/:id/mark/submit')!;
  expect(spans.some((span) => span.name === 'transaction' && span.traceId === submit.traceId)).toBe(true);
  const line = lines.map((text) => JSON.parse(text) as Record<string, unknown>).find((one) => one.traceId === submit.traceId);
  expect(line).toMatchObject({ method: 'POST', route: '/api/submissions/:id/mark/submit', status: 200 });
});

it('continues the trace of the web app, and passes it on to a job', async () => {
  const traceId = '4bf92f3577b34da6a3ce929d0e0e4736';
  await api
    .post('/api/auth/password-reset-requests', undefined, { email: 'nobody@example.com' })
    .set('traceparent', `00-${traceId}-00f067aa0ba902b7-01`)
    .expect(204);
  await api.app.get(JobQueue).workMails(() => Promise.resolve());
  await eventually(() => spans.some((span) => span.name === 'job mail' && span.traceId === traceId), 'the job');
  expect(spans.find((span) => span.parentSpanId === '00f067aa0ba902b7')!.traceId).toBe(traceId);
  expect(sent).not.toContain('nobody@example.com');
});

it('logs an error of the database without the row that it quotes', async () => {
  const again = api.owner.query(
    `insert into app_user (email, name, role, password_hash) values ($1, 'x', 'marker', 'x')`,
    [marker.email],
  );
  const error = await again.catch((reason: unknown) => reason);
  expect((error as { detail: string }).detail).toContain(marker.email);
  lines.length = 0;
  new Logger('Test').error(error);
  expect(JSON.parse(lines[0]!)).toMatchObject({ level: 'error', error: { code: '23505' } });
  expect(lines[0]).not.toContain(marker.email);
});

it('writes the kind of an error into the trace, and not its text', async () => {
  const failing = inSpan('failing step', {}, () => Promise.reject(new TypeError(`about ${marker.email}`)));
  await expect(failing).rejects.toThrow(TypeError);
  await eventually(() => spans.some((span) => span.name === 'failing step'), 'the span');
  expect(sent).toContain('TypeError');
  expect(sent).not.toContain(marker.email);
});
