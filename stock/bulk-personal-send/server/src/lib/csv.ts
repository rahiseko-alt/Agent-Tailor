// CSV injection guard: a cell whose text starts with = + - @ can be executed
// as a formula when the CSV is opened in a spreadsheet app. Leading spaces
// and tabs are stripped before the check (spreadsheet apps ignore them when
// parsing a formula), and a dangerous cell is returned stripped and prefixed
// with a single quote so the guard cannot be bypassed with padding.
export function sanitizeCsvValue(value: string | number): string {
  const text = String(value);
  const stripped = text.replace(/^[ \t]+/, '');
  return /^[=+\-@]/.test(stripped) ? `'${stripped}` : text;
}

export function csvCell(value: string | number): string {
  return `"${sanitizeCsvValue(value).replaceAll('"', '""')}"`;
}
