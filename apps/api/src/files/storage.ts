import {
  CopyObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { ConflictException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { inChildSpan } from '../telemetry/tracing.ts';

const UPLOAD_SECONDS = 10 * 60;
const DOWNLOAD_SECONDS = 60;

/** Only the browser writes here, with a signed address. */
const uploadKey = (id: string) => `uploads/${id}`;
/** Only this application writes here, so what was checked cannot be replaced. */
const fileKey = (id: string) => `files/${id}`;

// The region and the credentials come from the environment or the task role, as in every AWS program.
const connect = (endpoint: string | undefined) =>
  new S3Client({
    ...(endpoint && { endpoint, forcePathStyle: true }),
    // Otherwise the signed address asks the browser for a checksum that it does not make.
    requestChecksumCalculation: 'WHEN_REQUIRED',
    maxAttempts: 2,
    requestHandler: { connectionTimeout: 2000, requestTimeout: 10_000, throwOnRequestTimeout: true },
  });

/** The files in S3, or in something that speaks the same protocol. */
@Injectable()
export class Storage {
  private readonly logger = new Logger('Storage');
  private readonly bucket = process.env.S3_BUCKET;
  private readonly client = connect(process.env.S3_ENDPOINT);
  // The browser can know the storage under another address than this server does.
  private readonly signer = connect(process.env.S3_PUBLIC_ENDPOINT ?? process.env.S3_ENDPOINT);

  /** Works for one key, one type and one exact size. What really arrives is checked again later. */
  uploadUrl(id: string, contentType: string, byteSize: number): Promise<string> {
    const command = new PutObjectCommand({
      Bucket: this.name(),
      Key: uploadKey(id),
      ContentType: contentType,
      ContentLength: byteSize,
    });
    return this.ask(
      getSignedUrl(this.signer, command, {
        expiresIn: UPLOAD_SECONDS,
        signableHeaders: new Set(['host', 'content-type', 'content-length']),
      }),
    );
  }

  /** The type and the name are ours, and not those of the person who sent the file. */
  downloadUrl(id: string, contentType: string, fileName: string): Promise<string> {
    const command = new GetObjectCommand({
      Bucket: this.name(),
      Key: fileKey(id),
      ResponseContentType: contentType,
      ResponseContentDisposition: `inline; filename="${fileName.replace(/[^\w.-]/g, '_')}"`,
    });
    return this.ask(getSignedUrl(this.signer, command, { expiresIn: DOWNLOAD_SECONDS }));
  }

  /** The size and the version of what arrived. The version belongs to exactly these bytes. */
  async arrived(id: string): Promise<{ byteSize: number; etag: string }> {
    const head = await this.ask(this.client.send(new HeadObjectCommand({ Bucket: this.name(), Key: uploadKey(id) })));
    return { byteSize: head.ContentLength!, etag: head.ETag! };
  }

  /** Reads an upload before it is accepted. Fails when it is not the version that arrived() saw. */
  readUpload(id: string, etag: string, firstBytes?: number): AsyncIterable<Uint8Array> {
    return this.read(uploadKey(id), { IfMatch: etag, ...(firstBytes && { Range: `bytes=0-${firstBytes - 1}` }) });
  }

  readFile(id: string): AsyncIterable<Uint8Array> {
    return this.read(fileKey(id), {});
  }

  /** Copies the checked version to the place where no signed address can write. */
  async accept(id: string, etag: string): Promise<void> {
    const Bucket = this.name();
    await this.ask(
      this.client.send(
        new CopyObjectCommand({
          Bucket,
          Key: fileKey(id),
          CopySource: `${Bucket}/${uploadKey(id)}`,
          CopySourceIfMatch: etag,
        }),
      ),
    );
  }

  /** Deleting something that is not there is not an error in S3. */
  async remove(id: string): Promise<void> {
    const Objects = [{ Key: uploadKey(id) }, { Key: fileKey(id) }];
    const { Errors } = await this.ask(
      this.client.send(new DeleteObjectsCommand({ Bucket: this.name(), Delete: { Objects, Quiet: true } })),
    );
    // The answer is a success also when single files could not be deleted.
    if (Errors?.length) throw this.problem(new Error(`Not deleted: ${Errors.map((error) => error.Code).join()}`));
  }

  private async *read(key: string, options: { IfMatch?: string; Range?: string }): AsyncGenerator<Uint8Array> {
    const { Body } = await this.ask(
      this.client.send(new GetObjectCommand({ Bucket: this.name(), Key: key, ...options })),
    );
    try {
      yield* Body as AsyncIterable<Uint8Array>;
    } catch (error) {
      throw this.problem(error);
    }
  }

  private name(): string {
    if (!this.bucket) throw new ServiceUnavailableException('The file storage is not set up.');
    return this.bucket;
  }

  private async ask<Result>(work: Promise<Result>): Promise<Result> {
    try {
      return await inChildSpan('file storage', {}, () => work);
    } catch (error) {
      throw this.problem(error);
    }
  }

  private problem(error: unknown): Error {
    const status = error instanceof S3ServiceException ? error.$metadata.httpStatusCode : undefined;
    // 412: somebody has sent other bytes since the check.
    if (status === 404 || status === 412) return new ConflictException('The file did not arrive. Upload it again.');
    this.logger.error(error);
    return new ServiceUnavailableException('The file storage does not answer. Try again in a moment.');
  }
}
