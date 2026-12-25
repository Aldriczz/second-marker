import { CopyObjectCommand, HeadObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { createServer, type AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Upload } from '../src/contract.ts';
import { FilesService } from '../src/files/files.service.ts';
import { Storage } from '../src/files/storage.ts';
import { sendFile, TestApi, type TestSubmission, type TestUser } from './helpers.ts';

let api: TestApi;
let coordinator: TestUser;
let markers: [TestUser, TestUser];
let submission: TestSubmission;
let path: string;
let s3: S3Client;

const PDF = Buffer.from('%PDF-1.7\nAn invented page.');

beforeAll(async () => {
  api = await TestApi.start();
  s3 = new S3Client({ endpoint: process.env.S3_ENDPOINT!, forcePathStyle: true });
  coordinator = await api.user('coordinator');
  markers = [await api.user('marker'), await api.user('marker')];
});
afterAll(() => api.stop());
beforeEach(async () => {
  submission = await api.submission(coordinator);
  path = `/api/submissions/${submission.submissionId}`;
});

async function start(size: number, type = 'application/pdf'): Promise<Upload> {
  return (await api.post(`${path}/file-uploads`, coordinator, { type, size }).expect(201)).body;
}
async function attach(body: Uint8Array = PDF, type = 'application/pdf'): Promise<Upload> {
  const upload = await start(body.length, type);
  await sendFile(upload, body);
  await api.put(`${path}/file`, coordinator, { uploadId: upload.id }).expect(204);
  return upload;
}
const allocate = () =>
  api
    .post(`/api/assignments/${submission.assignment.id}/allocations`, coordinator, {
      submissionIds: [submission.submissionId],
      markerIds: markers.map((marker) => marker.id),
    })
    .expect(204);
const exists = (key: string) =>
  s3.send(new HeadObjectCommand({ Bucket: process.env.S3_BUCKET!, Key: key })).then(
    () => true,
    () => false,
  );
const states = () =>
  api.db.rows<{ id: string; state: string }>(
    'select id, state from stored_file where submission_id = $1 order by created_at',
    [submission.submissionId],
  );

describe('a file with a submission', () => {
  it('is signed for one type, one size and ten minutes', async () => {
    const query = new URL((await start(PDF.length)).url).searchParams;
    expect(query.get('X-Amz-SignedHeaders')!.split(';').sort()).toEqual(['content-length', 'content-type', 'host']);
    expect(query.get('X-Amz-Expires')).toBe('600');
  });

  it('can be read by the coordinator and the two markers, with our type and without a name', async () => {
    await attach();
    await allocate();
    for (const user of [coordinator, ...markers]) {
      const answer = await api.get(`${path}/file`, user).expect(302);
      const url = new URL(answer.headers.location!);
      expect(url.searchParams.get('X-Amz-Expires')).toBe('60');
      const file = await fetch(url);
      expect(Buffer.from(await file.arrayBuffer())).toEqual(PDF);
      expect(file.headers.get('content-type')).toBe('application/pdf');
      expect(file.headers.get('content-disposition')).toBe('inline; filename="S-001.pdf"');
    }
    const sheet = await api.get(`${path}/mark`, markers[0]).expect(200);
    expect(sheet.body.hasFile).toBe(true);
  });

  it('is not there for anybody else', async () => {
    await attach();
    await api.get(`${path}/file`, await api.user('coordinator')).expect(404);
    await api.get(`${path}/file`, markers[0]).expect(404);
    await allocate();
    await api.get(`${path}/file`, await api.user('marker')).expect(404);
  });

  it('is refused when its bytes are something else than it says', async () => {
    const page = Buffer.from('<script>alert(1)</script>');
    const upload = await start(page.length);
    await sendFile(upload, page);
    const { body } = await api.put(`${path}/file`, coordinator, { uploadId: upload.id }).expect(422);
    expect(body.message).toMatch(/not a PDF/);
    expect(await exists(`files/${upload.id}`)).toBe(false);
    await api.get(`${path}/file`, coordinator).expect(404);
  });

  it('gets the type of its bytes, and not the one that was announced', async () => {
    await attach(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2]), 'application/pdf');
    const { headers } = await api.get(`${path}/file`, coordinator).expect(302);
    const file = await fetch(headers.location!);
    expect(file.headers.get('content-type')).toBe('image/png');
  });

  it('is refused when another size arrives, or nothing', async () => {
    const upload = await start(PDF.length);
    await api.put(`${path}/file`, coordinator, { uploadId: upload.id }).expect(409);
    await sendFile(upload, Buffer.concat([PDF, PDF]));
    await api.put(`${path}/file`, coordinator, { uploadId: upload.id }).expect(422);
  });

  it('cannot be started with a wrong type or size', async () => {
    const ask = (body: object) => api.post(`${path}/file-uploads`, coordinator, body);
    await ask({ type: 'text/html', size: 10 }).expect(400);
    await ask({ type: 'application/pdf', size: 0 }).expect(400);
    await ask({ type: 'application/pdf', size: 10 * 1024 * 1024 + 1 }).expect(400);
  });

  it('stays what was checked, although the signed address still works', async () => {
    const upload = await attach();
    await sendFile(upload, Buffer.from('%PDF-1.7\nSomething else.  '));
    const { headers } = await api.get(`${path}/file`, coordinator).expect(302);
    expect(Buffer.from(await (await fetch(headers.location!)).arrayBuffer())).toEqual(PDF);
  });

  it('is refused when it is replaced while it is checked', async () => {
    const storage = api.app.get(Storage);
    const original = storage.arrived.bind(storage);
    const upload = await start(PDF.length);
    await sendFile(upload, PDF);
    const spy = vi.spyOn(storage, 'arrived').mockImplementationOnce(async (id) => {
      const seen = await original(id);
      await sendFile(upload, PDF.toReversed());
      return seen;
    });
    await api.put(`${path}/file`, coordinator, { uploadId: upload.id }).expect(409);
    expect(await exists(`files/${upload.id}`)).toBe(false);
    spy.mockRestore();
  });

  // moto copies without looking at this condition, so only the request can be checked here.
  it('is copied with the condition that it is still the checked version', async () => {
    const spy = vi.spyOn(S3Client.prototype, 'send');
    const upload = await attach();
    const copy = spy.mock.calls.map(([command]) => command).find((command) => command instanceof CopyObjectCommand);
    spy.mockRestore();
    const head = await s3.send(new HeadObjectCommand({ Bucket: process.env.S3_BUCKET!, Key: `uploads/${upload.id}` }));
    expect(copy!.input).toMatchObject({ Key: `files/${upload.id}`, CopySourceIfMatch: head.ETag });
  });

  it('can be replaced, and not when somebody marks it', async () => {
    const first = await attach();
    const second = await attach(Buffer.from('%PDF-1.7\nBetter.'));
    expect(await states()).toEqual([
      { id: first.id, state: 'unused' },
      { id: second.id, state: 'used' },
    ]);
    const late = await start(PDF.length);
    await sendFile(late, PDF);
    await allocate();
    await api.put(`${path}/file`, coordinator, { uploadId: late.id }).expect(409);
    await api.post(`${path}/file-uploads`, coordinator, { type: 'application/pdf', size: 10 }).expect(409);
  });

  it('two requests with the same upload use it once', async () => {
    const upload = await start(PDF.length);
    await sendFile(upload, PDF);
    const answers = await api.whileBothWaitFor(submission.submissionId, () =>
      Promise.all([1, 2].map(() => api.put(`${path}/file`, coordinator, { uploadId: upload.id }))),
    );
    expect(answers.map((answer) => answer.status).sort()).toEqual([204, 409]);
    expect(await states()).toEqual([{ id: upload.id, state: 'used' }]);
  });

  it('an upload works only for its own person, submission and purpose', async () => {
    const upload = await start(PDF.length);
    await sendFile(upload, PDF);
    const other = await api.submission(coordinator);
    await api.put(`/api/submissions/${other.submissionId}/file`, coordinator, { uploadId: upload.id }).expect(404);
    await api.put(`${path}/file`, await api.user('coordinator'), { uploadId: upload.id }).expect(404);
    await api
      .post(`/api/assignments/${submission.assignment.id}/imports`, coordinator, { uploadId: upload.id })
      .expect(404);
  });
});

describe('cleaning up', () => {
  const age = (minutes: number) =>
    api.owner.query(
      `update stored_file set created_at = now() - make_interval(mins => $2) where submission_id = $1`,
      [submission.submissionId, minutes],
    );

  it('deletes what never became a file, but only when its address has expired', async () => {
    const upload = await start(PDF.length);
    await sendFile(upload, PDF);
    const files = api.app.get(FilesService);
    await age(14);
    await files.sweep();
    expect(await exists(`uploads/${upload.id}`)).toBe(true);
    await age(16);
    await files.sweep();
    expect(await exists(`uploads/${upload.id}`)).toBe(false);
    expect(await states()).toEqual([]);
    await api.put(`${path}/file`, coordinator, { uploadId: upload.id }).expect(404);
  });

  it('deletes a replaced file and keeps the used one', async () => {
    const first = await attach();
    const second = await attach();
    await age(16);
    await api.app.get(FilesService).sweep();
    expect(await exists(`files/${first.id}`)).toBe(false);
    expect(await exists(`files/${second.id}`)).toBe(true);
    expect(await states()).toEqual([{ id: second.id, state: 'used' }]);
  });

  it('keeps the row when the storage does not answer, and tries again', async () => {
    const upload = await start(PDF.length);
    await age(16);
    const spy = vi.spyOn(api.app.get(Storage), 'remove').mockRejectedValueOnce(new Error('away'));
    await expect(api.app.get(FilesService).sweep()).rejects.toThrow('away');
    expect(await states()).toEqual([{ id: upload.id, state: 'unused' }]);
    spy.mockRestore();
    await api.app.get(FilesService).sweep();
    expect(await states()).toEqual([]);
  });

  it('keeps the row when the storage answers and could not delete one of the files', async () => {
    const upload = await start(PDF.length);
    await age(16);
    const errors = [{ Key: `uploads/${upload.id}`, Code: 'InternalError' }];
    // send() has several shapes, and this is the one that Storage uses.
    const client = S3Client.prototype as unknown as { send: (command: object) => Promise<object> };
    const spy = vi.spyOn(client, 'send').mockResolvedValueOnce({ Errors: errors });
    await expect(api.app.get(FilesService).sweep()).rejects.toThrow('The file storage does not answer');
    spy.mockRestore();
    expect(await states()).toEqual([{ id: upload.id, state: 'unused' }]);
  });
});

it.each([
  ['nobody listens', '', 5_000],
  // Two tries of ten seconds.
  ['it accepts and stays silent', 'silent', 25_000],
])('says that the storage is away, and everything else goes on: %s', { timeout: 40_000 }, async (_, kind, limit) => {
  const silent = createServer(() => undefined);
  await new Promise<void>((resolve) => silent.listen(0, '127.0.0.1', resolve));
  vi.stubEnv('S3_ENDPOINT', `http://127.0.0.1:${kind === 'silent' ? (silent.address() as AddressInfo).port : 1}`);
  const withoutStorage = await TestApi.start();
  vi.unstubAllEnvs();
  try {
    const upload = await start(PDF.length);
    const begin = Date.now();
    const { body } = await withoutStorage.put(`${path}/file`, coordinator, { uploadId: upload.id }).expect(503);
    expect(body.message).toMatch(/file storage does not answer/);
    expect(Date.now() - begin).toBeLessThan(limit);
    await withoutStorage.get('/api/assignments', coordinator).expect(200);
  } finally {
    await withoutStorage.stop();
    silent.close();
  }
});
