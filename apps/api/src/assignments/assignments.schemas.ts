import { z } from 'zod';
import { SUBMISSION_STATUSES } from '../rules.ts';

export const idSchema = z.uuid();
/** Any text that goes to the database. PostgreSQL cannot store the character NUL. */
export const storable = z
  .string()
  .trim()
  .refine((value) => !value.includes('\0'), 'has a character that cannot be stored');
const text = (max: number) =>
  storable.min(1, 'is required').max(max, `is longer than ${max} characters`);
const halfPoints = z.number().multipleOf(0.5, 'must be a whole or half number');

export const assignmentSchema = z.object({
  course: text(80),
  title: text(120),
  tolerance: halfPoints.min(0).max(900),
  lineTolerance: z.int().min(1).max(100).nullable(),
  rubric: z
    .array(
      z.object({
        title: text(80),
        guidance: storable.max(500),
        maxPoints: halfPoints.positive().max(100),
      }),
    )
    .min(1, 'needs at least one line')
    .max(20),
});
export type AssignmentInput = z.infer<typeof assignmentSchema>;

export const submissionSchema = z.object({ reference: text(40), work: text(40_000) });
export type SubmissionInput = z.infer<typeof submissionSchema>;

export const allocationSchema = z.object({
  submissionIds: z
    .array(idSchema)
    .min(1, 'choose at least one submission')
    .max(500)
    .refine((ids) => new Set(ids).size === ids.length, 'has the same submission twice'),
  markerIds: z
    .tuple([idSchema, idSchema])
    .refine(([first, second]) => first !== second, 'must be two different people'),
});
export type AllocationInput = z.infer<typeof allocationSchema>;

export const pageSchema = z.object({
  status: z.enum(SUBMISSION_STATUSES).optional(),
  search: storable.max(40).default(''),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});
export type PageInput = z.infer<typeof pageSchema>;
