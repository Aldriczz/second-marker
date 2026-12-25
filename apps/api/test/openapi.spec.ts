import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { AssignmentsService } from '../src/assignments/assignments.service.ts';
import { openApiDocument } from '../src/openapi.ts';
import { TestApi, type TestUser } from './helpers.ts';

let api: TestApi;
let coordinator: TestUser;

beforeAll(async () => {
  api = await TestApi.start();
  coordinator = await api.user('coordinator');
});
afterAll(() => api.stop());

it('has a checked-in document that is up to date (npm run client writes it)', async () => {
  const file = await readFile(new URL('../../../openapi.json', import.meta.url), 'utf8');
  expect(JSON.parse(file)).toEqual(JSON.parse(JSON.stringify(openApiDocument(api.app))));
});

it('describes the answer of every route', () => {
  const undocumented: string[] = [];
  for (const [path, operations] of Object.entries(openApiDocument(api.app).paths)) {
    for (const [method, { responses }] of Object.entries(operations as Record<string, { responses: object }>)) {
      const done = Object.entries(responses).filter(([status]) => /^[23]/.test(status));
      const isClear = done.length === 1 && (['204', '302'].includes(done[0]![0]) || 'content' in done[0]![1]);
      if (!isClear) undocumented.push(`${method} ${path}`);
    }
  }
  expect(undocumented).toEqual([]);
});

it('does not send a field that the document does not name', async () => {
  const id = coordinator.id;
  const leaking = [{ id, name: 'Test marker', password_hash: 'secret' }];
  vi.spyOn(api.app.get(AssignmentsService), 'markers').mockResolvedValueOnce(leaking);
  const { body } = await api.get('/api/markers', coordinator).expect(200);
  expect(body).toEqual([{ id, name: 'Test marker' }]);
});

it('fails instead of sending an answer that does not fit the document', async () => {
  vi.spyOn(api.app.get(AssignmentsService), 'markers').mockResolvedValueOnce([{ id: 'not-an-id', name: 'Test' }]);
  const { body } = await api.get('/api/markers', coordinator).expect(500);
  expect(JSON.stringify(body)).not.toContain('not-an-id');
});
