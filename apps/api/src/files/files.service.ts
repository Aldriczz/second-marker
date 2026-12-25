import { ConflictException, Inject, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import type pg from 'pg';
import type { CurrentUser, SubmissionStatus, Upload } from '../contract.ts';
import { Db } from '../db.ts';
import { notify } from '../live/notify.ts';
import { type AttachmentType, detectType, extensionOf, LONGEST_SIGNATURE } from './file-type.ts';
import { Storage } from './storage.ts';

interface FileToSend {
  assignmentId: string;
  submissionId?: string;
  fileName?: string;
  contentType: string;
  byteSize: number;
}

/** For a query where the submission is called "s". */
export const HAS_FILE = `exists (
  select 1 from stored_file file where file.submission_id = s.id and file.state = 'used'
) as has_file`;

export interface ArrivedFile {
  id: string;
  fileName: string | null;
  etag: string;
}

/** The files that people upload: what is on its way, what is used, and what can be deleted. */
@Injectable()
export class FilesService {
  constructor(
    @Inject(Db) private readonly db: Db,
    @Inject(Storage) private readonly storage: Storage,
  ) {}

  /** The caller has checked that this person may add the file. */
  async start(userId: string, file: FileToSend): Promise<Upload> {
    const [row] = await this.db.rows<{ id: string }>(
      `insert into stored_file (assignment_id, submission_id, created_by, file_name, content_type, byte_size)
       values ($1, $2, $3, $4, $5, $6) returning id`,
      [file.assignmentId, file.submissionId ?? null, userId, file.fileName ?? null, file.contentType, file.byteSize],
    );
    const { id } = row!;
    return { id, url: await this.storage.uploadUrl(id, file.contentType, file.byteSize), contentType: file.contentType };
  }

  /** Finds an upload of this person for this thing, and compares its real size with the announced one. */
  async arrived(userId: string, uploadId: string, target: { assignmentId?: string; submissionId?: string }): Promise<ArrivedFile> {
    const [file] = await this.db.rows<{ id: string; fileName: string | null; byteSize: number }>(
      `select id, file_name as "fileName", byte_size as "byteSize" from stored_file
       where id = $1 and created_by = $2 and state = 'uploading'
         and submission_id is not distinct from $3::uuid and assignment_id = coalesce($4::uuid, assignment_id)`,
      [uploadId, userId, target.submissionId ?? null, target.assignmentId ?? null],
    );
    if (!file) throw new NotFoundException('This upload does not exist any more. Upload the file again.');
    const { byteSize, etag } = await this.storage.arrived(file.id);
    if (byteSize !== file.byteSize) {
      throw new UnprocessableEntityException('The file that arrived has another size. Upload it again.');
    }
    return { id: file.id, fileName: file.fileName, etag };
  }

  /** False when another request has already used this upload, or when it is too old. */
  async use(client: pg.PoolClient, fileId: string): Promise<boolean> {
    const { rowCount } = await client.query(
      `update stored_file set state = 'used' where id = $1 and state = 'uploading'`,
      [fileId],
    );
    return rowCount === 1;
  }

  /** A file for one submission, until somebody marks it. A new one replaces the last one. */
  async startAttachment(coordinatorId: string, submissionId: string, contentType: AttachmentType, byteSize: number): Promise<Upload> {
    const [submission] = await this.db.rows<{ assignment_id: string; status: SubmissionStatus }>(
      `select s.assignment_id, s.status from submission s join assignment a on a.id = s.assignment_id
       where s.id = $1 and a.created_by = $2`,
      [submissionId, coordinatorId],
    );
    refuseWhenMarked(submission);
    return this.start(coordinatorId, { assignmentId: submission!.assignment_id, submissionId, contentType, byteSize });
  }

  async attach(coordinatorId: string, submissionId: string, uploadId: string): Promise<void> {
    const file = await this.arrived(coordinatorId, uploadId, { submissionId });
    const start = Buffer.concat(await Array.fromAsync(this.storage.readUpload(file.id, file.etag, LONGEST_SIGNATURE)));
    const type = detectType(start);
    if (!type) throw new UnprocessableEntityException('This is not a PDF, PNG or JPEG file, whatever its name says.');
    await this.storage.accept(file.id, file.etag);

    await this.db.transaction(async (client) => {
      // The row that an allocation locks too, so no marker can get the work between the check and the file.
      const { rows } = await client.query<{ assignment_id: string; status: SubmissionStatus }>(
        'select assignment_id, status from submission where id = $1 for update',
        [submissionId],
      );
      refuseWhenMarked(rows[0]);
      await client.query(`update stored_file set state = 'unused' where submission_id = $1 and state = 'used'`, [
        submissionId,
      ]);
      if (!(await this.use(client, file.id))) throw new ConflictException('This upload was already used.');
      await client.query('update stored_file set content_type = $2 where id = $1', [file.id, type]);
      await notify(client, [coordinatorId], { type: 'assignment', id: rows[0]!.assignment_id });
    });
  }

  /** An address that works for one minute, for the coordinator and the two markers of the submission. */
  async attachmentUrl(user: CurrentUser, submissionId: string): Promise<string> {
    const [file] = await this.db.rows<{ id: string; reference: string; content_type: string }>(
      `select f.id, s.reference, f.content_type
       from submission s
       join assignment a on a.id = s.assignment_id
       join stored_file f on f.submission_id = s.id and f.state = 'used'
       where s.id = $1 and (
         a.created_by = $2 or exists (select 1 from mark m where m.submission_id = s.id and m.marker_id = $2)
       )`,
      [submissionId, user.id],
    );
    if (!file) throw new NotFoundException('File not found.');
    return this.storage.downloadUrl(file.id, file.content_type, `${file.reference}.${extensionOf(file.content_type)}`);
  }

  /**
   * Deletes what nobody uses. After 15 minutes no signed address works any more, so nothing can arrive
   * after the deletion. First the object and then the row: a crash in between is repaired by the next run.
   */
  async sweep(): Promise<void> {
    const old = `created_at < now() - interval '15 minutes'`;
    await this.db.rows(`update stored_file set state = 'unused' where state = 'uploading' and ${old}`);
    const unused = await this.db.rows<{ id: string }>(
      `select id from stored_file where state = 'unused' and ${old} order by created_at limit 100`,
    );
    for (const { id } of unused) {
      await this.storage.remove(id);
      await this.db.rows('delete from stored_file where id = $1', [id]);
    }
  }
}

function refuseWhenMarked(submission: { status: SubmissionStatus } | undefined): void {
  if (!submission) throw new NotFoundException('Submission not found.');
  if (submission.status !== 'unassigned') {
    throw new ConflictException('This submission has its markers. They must both judge the same work.');
  }
}
