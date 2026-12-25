import { describe, expect, it } from 'vitest';
import { FileProblem, readRows, rowProblem } from './csv-rows.ts';

/** The text in pieces of a few bytes, as a network would deliver it. */
async function* pieces(content: string | Uint8Array, size = 3): AsyncGenerator<Uint8Array> {
  const bytes = typeof content === 'string' ? new TextEncoder().encode(content) : content;
  for (let start = 0; start < bytes.length; start += size) yield await Promise.resolve(bytes.subarray(start, start + size));
}
const read = (content: string | Uint8Array, size?: number) => Array.fromAsync(readRows(pieces(content, size)));
const problem = async (content: string | Uint8Array) => {
  const error: unknown = await read(content).catch((caught: unknown) => caught);
  expect(error).toBeInstanceOf(FileProblem);
  return (error as FileProblem).message;
};

describe('readRows', () => {
  it('reads quotes, line breaks and other alphabets, cut at any byte', async () => {
    const text = 'reference,work\r\nS-1,"Two lines,\nand a ""quote"""\r\nS-2,Café 学生 🎓\r\n';
    for (const size of [1, 2, 7, 1000]) {
      expect(await read(text, size)).toEqual([
        { row: 2, reference: 'S-1', work: 'Two lines,\nand a "quote"' },
        { row: 3, reference: 'S-2', work: 'Café 学生 🎓' },
      ]);
    }
  });

  it('finds the columns by name, in any order, and drops the others', async () => {
    const rows = await read('Student name,WORK, Reference \nA Person,An answer,S-1\n');
    expect(rows).toEqual([{ row: 2, reference: 'S-1', work: 'An answer' }]);
  });

  it('reads the semicolons that a spreadsheet writes in many countries, and a byte order mark', async () => {
    expect(await read('\uFEFFreference;work\nS-1;One, two\n')).toEqual([{ row: 2, reference: 'S-1', work: 'One, two' }]);
  });

  it('keeps a row that is too short, so that it can be reported', async () => {
    expect(await read('reference,work\nS-1\n')).toEqual([{ row: 2, reference: 'S-1', work: '' }]);
  });

  it('refuses a row with more values than columns, because its text would be cut at a comma', async () => {
    const reason = 'row has more values than there are columns. Put text with a "," in quotes';
    const problems = async (text: string) => (await read(text)).map((row) => [row.reference, rowProblem(row)]);
    expect(await problems('reference,work\nS-1,Hello, this is cut\nS-2,"Hello, this is whole"\n')).toEqual([
      ['S-1', reason],
      ['S-2', null],
    ]);
    // Also when the cut text lands in a column that is not read, or that has no name.
    expect(await problems('reference,work,name\nS-1,Hello, this is cut,\n')).toEqual([['S-1', reason]]);
    expect(await problems('reference,work,\nS-1,Hello, this is cut\nS-2,whole,\n')).toEqual([
      ['S-1', reason],
      ['S-2', null],
    ]);
  });

  it('finds the end of each row, also when the file mixes line endings', async () => {
    const works = async (text: string) => {
      const found = await Promise.all([1, 5, 1000].map((size) => read(text, size)));
      expect(found[0]).toEqual(found[1]);
      expect(found[0]).toEqual(found[2]);
      return found[0]!.map((row) => row.work);
    };
    expect(await works('reference,work\r\nS-1,one\nS-2,two\nS-3,three\n')).toEqual(['one', 'two', 'three']);
    expect(await works('reference,work\nS-1,one\r\nS-2,two\nS-3,three\r\n')).toEqual(['one', 'two', 'three']);
    // Old spreadsheets write only a carriage return. Inside other files it is part of the text.
    expect(await works('reference,work\rS-1,one; a\rS-2,two')).toEqual(['one; a', 'two']);
    expect(await works('reference,work\nS-1,one\rmore\n')).toEqual(['one\rmore']);
  });

  it('counts empty rows for the limit, so a file of line breaks ends early', async () => {
    const text = `reference,work\nS-1,x\n${'\n'.repeat(5_000_000)}`;
    const start = performance.now();
    await expect(Array.fromAsync(readRows(pieces(text, 65_536)))).rejects.toThrow('more than 20,000 rows');
    expect(performance.now() - start).toBeLessThan(2000);
  });

  it('skips empty rows, and still counts them', async () => {
    const rows = await read('reference,work\nS-1,x\n\n,\nS-2,y\n,,\n');
    expect(rows.map((row) => [row.row, row.reference])).toEqual([
      [2, 'S-1'],
      [5, 'S-2'],
    ]);
  });

  it('explains what is wrong with the whole file', async () => {
    expect(await problem('')).toBe('The file is empty.');
    expect(await problem('name,answer\nA,B\n')).toBe('The first line must name the columns "reference" and "work".');
    expect(await problem('reference,work\nS-1,"never closed\nS-2,x\n')).toMatch(/quote/);
    expect(await problem(new Uint8Array([...new TextEncoder().encode('reference,work\nS-1,caf'), 0xe9, 0x0a]))).toMatch(
      /UTF-8/,
    );
  });

  it('stops at a row that is much too large, before the whole row is in memory', async () => {
    const text = `reference,work\nS-1,"${'x'.repeat(400_000)}"\n`;
    let sent = 0;
    async function* counted() {
      for await (const piece of pieces(text, 16_384)) {
        sent += piece.length;
        yield piece;
      }
    }
    await expect(Array.fromAsync(readRows(counted()))).rejects.toThrow(FileProblem);
    expect(sent).toBeLessThan(400_000);
  });
});

describe('rowProblem', () => {
  it('accepts what the form accepts', () => {
    expect(rowProblem({ row: 2, reference: 'S-1', work: 'x' })).toBeNull();
    expect(rowProblem({ row: 2, reference: 'R'.repeat(40), work: 'x'.repeat(40_000) })).toBeNull();
  });

  it('gives a reason in words', () => {
    expect(rowProblem({ row: 2, reference: ' ', work: 'x' })).toBe('reference is required');
    expect(rowProblem({ row: 2, reference: 'S', work: '' })).toBe('work is required');
    expect(rowProblem({ row: 2, reference: 'R'.repeat(41), work: 'x' })).toBe('reference is longer than 40 characters');
    expect(rowProblem({ row: 2, reference: 'S', work: 'x'.repeat(40_001) })).toBe('work is longer than 40000 characters');
    expect(rowProblem({ row: 2, reference: 'S', work: 'a\0b' })).toBe('work has a character that cannot be stored');
  });
});
