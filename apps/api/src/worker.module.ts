import {
  type BeforeApplicationShutdown,
  Inject,
  Injectable,
  Logger,
  Module,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { MailRunner } from './accounts/mail.runner.ts';
import { Db } from './db.ts';
import { FilesService } from './files/files.service.ts';
import { Storage } from './files/storage.ts';
import { ImportRunner } from './import/import.runner.ts';
import { Mailer } from './mailer.ts';
import { JobQueue } from './queue.ts';
import { Telemetry } from './telemetry/telemetry.ts';

const SWEEP_EVERY = 30_000;

@Injectable()
class Worker implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger('Worker');
  private timer?: NodeJS.Timeout;

  constructor(
    @Inject(JobQueue) private readonly queue: JobQueue,
    @Inject(ImportRunner) private readonly imports: ImportRunner,
    @Inject(MailRunner) private readonly mails: MailRunner,
    @Inject(FilesService) private readonly files: FilesService,
  ) {}

  async onApplicationBootstrap() {
    await this.queue.workMails((job) => this.mails.run(job));
    await this.queue.workImports(async (importId) => {
      const start = performance.now();
      await this.imports.run(importId);
      this.logger.log(`Import ${importId} done in ${Math.round(performance.now() - start)} ms`);
    });
    await this.sweep();
    this.timer = setInterval(() => void this.sweep(), SWEEP_EVERY);
    this.logger.log('Waiting for jobs');
  }

  private async sweep(): Promise<void> {
    // The next sweep tries again, so a database or a storage that is away for a moment must not end the worker.
    for (const job of [this.imports, this.files]) {
      await job.sweep().catch((error: unknown) => this.logger.error(error));
    }
  }

  beforeApplicationShutdown() {
    clearInterval(this.timer);
  }
}

@Module({ providers: [Db, JobQueue, ImportRunner, Storage, FilesService, Mailer, MailRunner, Worker, Telemetry] })
export class WorkerModule {}
