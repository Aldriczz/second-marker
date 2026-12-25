/**
 * Stops a spreadsheet from running a typed value as a formula. Every cell has quotes, so a program that
 * splits at semicolons cannot start a new cell, and with it a new formula, in the middle of a text.
 */
function cell(value: string | number): string {
  const text = String(value);
  const safe = typeof value === 'string' && /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function toCsv(rows: (string | number)[][]): string {
  // The byte order mark tells a spreadsheet that the file is UTF-8.
  return '\uFEFF' + rows.map((row) => `${row.map(cell).join(',')}\r\n`).join('');
}
