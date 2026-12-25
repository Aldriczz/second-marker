// Reads a CSV file row by row. The API uses it to check an upload, and the worker to import it, so
// both always agree on what a row is.
import { Readable } from 'node:stream';
import { CsvError, parse } from 'csv-parse';
import { submissionSchema } from '../assignments/assignments.schemas.ts';

export interface SubmissionRow {
  /** The row number that a spreadsheet shows. The first line has the names of the columns. */
  row: number;
  reference: string;
  work: string;
  /** Set when the row itself is broken. Its reference and work cannot be trusted then. */
  problem?: string;
}

/** Something wrong with the file as a whole. The message is shown to the person who uploaded it. */
export class FileProblem extends Error {}

// Above the longest allowed work, so that such a row can still be named in the report.
const LONGEST_ROW = 200_000;
export const MAX_ROWS = 20_000;

export async function* readRows(bytes: AsyncIterable<Uint8Array>): AsyncGenerator<SubmissionRow> {
  const { delimiter, lineEnds, text } = await findFormat(decode(bytes));
  const parser = parse({
    delimiter,
    // Without a list, the parser takes the first line ending that it sees for the whole file.
    record_delimiter: lineEnds,
    // Too many values are found below, where only that row is refused and not the whole file.
    relax_column_count: true,
    max_record_size: LONGEST_ROW,
  });
  const source = Readable.from(text);
  // pipe() does not pass errors on. Without this line a broken upload would wait for ever.
  source.on('error', (error) => parser.destroy(error));
  source.pipe(parser);

  let columns: Columns | null = null;
  let row = 1;
  try {
    for await (const values of parser as AsyncIterable<string[]>) {
      if (!columns) {
        if (values.join('') === '') throw new FileProblem('The file is empty.');
        columns = findColumns(values);
        continue;
      }
      row++;
      if (row - 1 > MAX_ROWS) {
        throw new FileProblem(`The file has more than ${MAX_ROWS.toLocaleString('en-GB')} rows, empty ones included. Split it.`);
      }
      // Spreadsheets often write empty rows at the end. They count, so later row numbers stay right.
      if (values.every((value) => value.trim() === '')) continue;
      yield {
        row,
        reference: (values[columns.reference] ?? '').trim(),
        work: (values[columns.work] ?? '').trim(),
        problem: isTooWide(values, columns.names)
          ? `row has more values than there are columns. Put text with a "${delimiter}" in quotes`
          : undefined,
      };
    }
  } catch (error) {
    if (!(error instanceof CsvError)) throw error;
    throw new FileProblem(explain(error, row + 1));
  } finally {
    source.destroy();
  }
  if (!columns) throw new FileProblem('The file is empty.');
}

/** Null when the row can be imported. The rules are those of the form for one submission. */
export function rowProblem(row: SubmissionRow): string | null {
  if (row.problem) return row.problem;
  const issue = submissionSchema.safeParse(row).error?.issues[0];
  return issue ? `${issue.path.join('.')} ${issue.message}` : null;
}

async function* decode(bytes: AsyncIterable<Uint8Array>): AsyncGenerator<string> {
  // fatal: without it, letters of another encoding would silently become question marks.
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const next = (part?: Uint8Array) => {
    try {
      return part ? decoder.decode(part, { stream: true }) : decoder.decode();
    } catch {
      throw new FileProblem('The file is not UTF-8 text. In the spreadsheet, save it as "CSV UTF-8".');
    }
  };
  for await (const part of bytes) yield next(part);
  yield next();
}

/** Looks at the first line only. Where a comma is the decimal sign, spreadsheets write semicolons. */
async function findFormat(text: AsyncGenerator<string>) {
  let start = '';
  while (!start.includes('\n') && start.length < LONGEST_ROW) {
    const next = await text.next();
    if (next.done) break;
    start += next.value;
  }
  const firstEnd = /\r\n|\n|\r/.exec(start);
  const firstLine = start.slice(0, firstEnd?.index);
  // Only old spreadsheets end a row with a single carriage return. Elsewhere it is part of the text.
  const lineEnds = firstEnd?.[0] === '\r' ? ['\r\n', '\n', '\r'] : ['\r\n', '\n'];
  async function* all() {
    yield start;
    yield* text;
  }
  return { delimiter: firstLine.includes(';') ? ';' : ',', lineEnds, text: all() };
}

interface Columns {
  reference: number;
  work: number;
  names: string[];
}

function findColumns(row: string[]): Columns {
  const names = row.map((name) => name.trim().toLowerCase());
  const columns = { reference: names.indexOf('reference'), work: names.indexOf('work'), names };
  if (columns.reference === -1 || columns.work === -1) {
    throw new FileProblem('The first line must name the columns "reference" and "work".');
  }
  return columns;
}

/** True when a value has no column. Then a comma in the text was read as the end of a value. */
function isTooWide(values: string[], names: string[]): boolean {
  return values.length > names.length || values.some((value, index) => !names[index] && value.trim() !== '');
}

function explain(error: CsvError, row: number): string {
  if (error.code === 'CSV_MAX_RECORD_SIZE') {
    return `Row ${row} is longer than ${LONGEST_ROW} characters. A quote that is never closed can cause this.`;
  }
  return `Row ${row} cannot be read. Check the quotes in and around it.`;
}
