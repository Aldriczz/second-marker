import { ConflictException, Inject, Injectable, UnprocessableEntityException } from '@nestjs/common';
import { AssignmentsService } from '../assignments/assignments.service.ts';
import type { ImportRejection, ImportSummary, ImportView, Upload } from '../contract.ts';
import { toCsv } from '../csv.ts';
import { Db } from '../db.ts';
import { FilesService } from '../files/files.service.ts';
import { Storage } from '../files/storage.ts';
import { notify } from '../live/notify.ts';
import { JobQueue } from '../queue.ts';
import { FileProblem, readRows } from './csv-rows.ts';

// Enough to draw where they are. With more than this, only the CSV file has them all.
const REJECTIONS_SHOWN = 200;

const SUMMARY = `id, file_name as "fileName", status, total_rows as "totalRows", processed_rows as "processedRows",
  added_rows as "addedRows", processed_rows - added_rows as "rejectedRows", message,
  created_at as "createdAt", finished_at as "finishedAt"`;

@Injectable()
export class ImportService {
  constructor(
    @Inject(Db) private readonly db: Db,
    @Inject(JobQueue) private readonly queue: JobQueue,
    @Inject(AssignmentsService) private readonly assignments: AssignmentsService,
    @Inject(FilesService) private readonly files: FilesService,
    @Inject(Storage) private readonly storage: Storage,
  ) {}

  async startUpload(coordinatorId: string, assignmentId: string, fileName: string, byteSize: number): Promise<Upload> {
    await this.assignments.findOwn(coordinatorId, assignmentId);
    return this.files.start(coordinatorId, { assignmentId, fileName, contentType: 'text/csv', byteSize });
  }

  /** Reads the whole file once before it is accepted, so a mistake is found while somebody waits. */
  async create(coordinatorId: string, assignmentId: string, uploadId: string): Promise<{ id: string }> {
    await this.assignments.findOwn(coordinatorId, assignmentId);
    const file = await this.files.arrived(coordinatorId, uploadId, { assignmentId });
    const totalRows = await this.countRows(this.storage.readUpload(file.id, file.etag));
    await this.storage.accept(file.id, file.etag);

    // The import, its file and its job are saved together or not at all.
    return this.db.transaction(async (client) => {
      if (!(await this.files.use(client, file.id))) throw new ConflictException('This upload was already used.');
      const { rows } = await client.query<{ id: string }>(
        `insert into import (assignment_id, created_by, file_name, file_id, total_rows)
         values ($1, $2, $3, $4, $5) returning id`,
        [assignmentId, coordinatorId, file.fileName, file.id, totalRows],
      );
      const { id } = rows[0]!;
      await this.queue.sendImport(id, client);
      await notify(client, [coordinatorId], { type: 'assignment', id: assignmentId });
      return { id };
    });
  }

  private async countRows(bytes: AsyncIterable<Uint8Array>): Promise<number> {
    try {
      let rows = 0;
      for await (const _ of readRows(bytes)) rows++;
      if (rows === 0) throw new FileProblem('The file has no rows below the names of the columns.');
      return rows;
    } catch (error) {
      if (error instanceof FileProblem) throw new UnprocessableEntityException(error.message);
      throw error;
    }
  }

  async view(coordinatorId: string, assignmentId: string): Promise<ImportView> {
    const assignment = await this.assignments.findOwn(coordinatorId, assignmentId);
    const imports = await this.db.rows<ImportSummary>(
      `select ${SUMMARY} from import where assignment_id = $1 order by created_at desc limit 20`,
      [assignmentId],
    );
    const rejections = imports[0] ? await this.rejections(imports[0].id, REJECTIONS_SHOWN) : [];
    return { assignmentTitle: assignment.title, course: assignment.course, imports, rejections };
  }

  async rejectionsCsv(coordinatorId: string, assignmentId: string, importId: string): Promise<string> {
    await this.assignments.findOwn(coordinatorId, assignmentId);
    const rejections = await this.rejections(importId, null, assignmentId);
    return toCsv([
      ['row', 'reference', 'reason'],
      ...rejections.map((rejection) => [rejection.row, rejection.reference, rejection.reason]),
    ]);
  }

  private rejections(importId: string, limit: number | null, assignmentId?: string): Promise<ImportRejection[]> {
    return this.db.rows<ImportRejection>(
      `select r.row_number as row, r.reference, r.reason
       from import_rejection r join import i on i.id = r.import_id
       where r.import_id = $1 and ($3::uuid is null or i.assignment_id = $3)
       order by r.row_number limit $2`,
      [importId, limit, assignmentId ?? null],
    );
  }
}
