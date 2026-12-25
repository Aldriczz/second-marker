import { z } from 'zod';
import { idSchema, storable } from '../assignments/assignments.schemas.ts';
import { ATTACHMENT_TYPES } from './file-type.ts';

const megabytes = (max: number) =>
  z
    .int()
    .min(1, 'is empty')
    .max(max * 1024 * 1024, `is larger than ${max} MB`);

export const importUploadSchema = z.object({ name: storable.min(1).max(200), size: megabytes(20) });
export type ImportUploadInput = z.infer<typeof importUploadSchema>;

export const attachmentUploadSchema = z.object({
  type: z.enum(ATTACHMENT_TYPES, 'must be a PDF, a PNG or a JPEG'),
  size: megabytes(10),
});
export type AttachmentUploadInput = z.infer<typeof attachmentUploadSchema>;

export const uploadedSchema = z.object({ uploadId: idSchema });
export type UploadedInput = z.infer<typeof uploadedSchema>;
