import { z } from 'zod';
import { storable } from '../assignments/assignments.schemas.ts';

export const linesSchema = z.object({
  version: z.int().min(0).describe('The version that these lines were made from.'),
  lines: z
    .array(
      z.object({
        rubricLineId: z.uuid(),
        points: z.number().nullable(),
        comment: storable.max(2000),
      }),
    )
    .max(20)
    .refine(
      (lines) => new Set(lines.map((line) => line.rubricLineId)).size === lines.length,
      'has the same rubric line twice',
    ),
});
export type LinesInput = z.infer<typeof linesSchema>;

export const settlementSchema = z.object({
  points: z.number(),
  reason: storable.min(1, 'is required').max(2000),
});
export type SettlementInput = z.infer<typeof settlementSchema>;

export const correctionSchema = settlementSchema.extend({
  previousPoints: z.number().describe('The final mark on the page of the coordinator. A newer one is not overwritten.'),
});
export type CorrectionInput = z.infer<typeof correctionSchema>;
