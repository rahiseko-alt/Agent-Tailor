import { execFile } from 'node:child_process';
import type { ParseResult, Parser } from '../src/parse';
import { SCHEMA, systemPrompt, toResult } from '../src/parse';

/**
 * 見本で動かすときだけ使う。本番の API キーの代わりに、手元の Claude Code（claude -p）で
 * 本番と同じ指示文・同じ出力の形・同じモデル（Haiku）で読み分ける。
 */
export class CliParser implements Parser {
  async parse(text: string, today: string): Promise<ParseResult> {
    const out = await new Promise<string>((resolve, reject) =>
      execFile(
        'claude',
        ['-p', '--model', 'haiku', '--tools', '', '--system-prompt', systemPrompt(today), '--json-schema', JSON.stringify(SCHEMA), '--output-format', 'json', '--', text],
        { timeout: 120_000, maxBuffer: 8 * 1024 * 1024, cwd: '/tmp' },
        (err, stdout) => (err ? reject(err) : resolve(stdout)),
      ),
    );
    const data = JSON.parse(out);
    if (data.is_error) throw new Error(String(data.result));
    return toResult(data.structured_output);
  }
}
