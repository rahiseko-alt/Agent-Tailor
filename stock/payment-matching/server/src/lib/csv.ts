// CSV injection guard: a cell whose text starts with = + - @ can be executed
// as a formula when the CSV is opened in a spreadsheet app. Some spreadsheet
// apps ignore leading spaces/tabs before judging a cell, so leading spaces
// and tabs are stripped first, and only then is the first character checked;
// formula-like cells are prefixed with a single quote.
export function sanitizeCsvValue(value: string | number): string {
  const text = String(value).replace(/^[ \t]+/, '');
  return /^[=+\-@]/.test(text) ? `'${text}` : text;
}

export function csvCell(value: string | number): string {
  return `"${sanitizeCsvValue(value).replaceAll('"', '""')}"`;
}
