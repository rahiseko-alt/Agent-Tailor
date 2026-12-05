import { describe, expect, it } from 'vitest';
import { parseCsv } from './csv-parse.js';

describe('parseCsv', () => {
  it('parses plain rows', () => {
    expect(parseCsv('a,b,c\n1,2,3\n')).toEqual([['a', 'b', 'c'], ['1', '2', '3']]);
  });

  it('parses quoted cells with commas, quotes and newlines', () => {
    expect(parseCsv('a,b\n"x,y","z""w"\n')).toEqual([['a', 'b'], ['x,y', 'z"w']]);
    expect(parseCsv('a\n"line1\nline2"\n')).toEqual([['a'], ['line1\nline2']]);
  });

  it('handles CRLF line endings and a BOM', () => {
    expect(parseCsv('a,b\r\n1,2\r\n')).toEqual([['a', 'b'], ['1', '2']]);
    expect(parseCsv('\uFEFFa,b\n1,2\n')).toEqual([['a', 'b'], ['1', '2']]);
  });

  it('does not add an empty row for a trailing newline', () => {
    expect(parseCsv('a\n1\n')).toEqual([['a'], ['1']]);
    expect(parseCsv('a\n1')).toEqual([['a'], ['1']]);
  });
});
