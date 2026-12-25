import { applyDecorators, SerializeOptions } from '@nestjs/common';
import { ApiResponse } from '@nestjs/swagger';
import type { z } from 'zod';

interface AnswerOptions {
  status?: number;
  /** Each item is checked against the schema. */
  list?: boolean;
}

/** What a route answers. The document shows this schema, and the interceptor in app.ts applies it. */
export const Answer = (schema: z.ZodType, { status = 200, list = false }: AnswerOptions = {}) =>
  applyDecorators(
    SerializeOptions({ schema }),
    ApiResponse({ status, standardSchema: schema, isArray: list, description: 'Done' }),
  );

export const NoContent = () => ApiResponse({ status: 204, description: 'Done, with no body' });

export const RedirectToFile = () =>
  ApiResponse({ status: 302, description: 'To an address of the file that works for one minute' });

/** A file with a header row. It is text, so no schema filters it. */
export const CsvFile = () =>
  ApiResponse({
    status: 200,
    description: 'A CSV file with a header row',
    content: { 'text/csv': { schema: { type: 'string' } } },
  });
