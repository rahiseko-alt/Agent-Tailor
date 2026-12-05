// Minimal CSV reader: handles a UTF-8 BOM, quoted cells, escaped quotes (""),
// commas and newlines inside quotes, and both CRLF and LF line endings.
export function parseCsv(text: string): string[][] {
  const src = text.startsWith('\uFEFF') ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  let i = 0;

  const endCell = (): void => { row.push(cell); cell = ''; };
  const endRow = (): void => { endCell(); rows.push(row); row = []; };

  while (i < src.length) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') { cell += '"'; i += 2; continue; }
        inQuotes = false; i += 1; continue;
      }
      cell += ch; i += 1; continue;
    }
    if (ch === '"' && cell === '') { inQuotes = true; i += 1; continue; }
    if (ch === ',') { endCell(); i += 1; continue; }
    if (ch === '\r') { endRow(); i += src[i + 1] === '\n' ? 2 : 1; continue; }
    if (ch === '\n') { endRow(); i += 1; continue; }
    cell += ch; i += 1;
  }
  // Flush the last row unless the input ended exactly at a line break.
  if (cell !== '' || row.length > 0) endRow();
  return rows;
}
