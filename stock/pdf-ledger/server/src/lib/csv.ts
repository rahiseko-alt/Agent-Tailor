// CSV injection guard: a cell whose text starts with = + - @ can be executed
// as a formula when the CSV is opened in a spreadsheet app. Leading spaces
// and tabs are stripped before the check (some spreadsheet apps trim them
// and then still treat the cell as a formula), and dangerous cells are
// returned stripped and prefixed with a single quote.
export function sanitizeCsvValue(value: string | number): string {
  const text = String(value);
  const stripped = text.replace(/^[ \t]+/, '');
  return /^[=+\-@]/.test(stripped) ? `'${stripped}` : text;
}

export function csvCell(value: string | number): string {
  return `"${sanitizeCsvValue(value).replaceAll('"', '""')}"`;
}
