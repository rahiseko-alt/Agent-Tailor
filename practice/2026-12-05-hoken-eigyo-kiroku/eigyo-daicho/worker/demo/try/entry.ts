import { handleText } from '../../src/logic';
import { SCHEMA, systemPrompt, toResult, type ParseResult, type Parser } from '../../src/parse';
import { MemorySheetsLedger } from '../../src/sheet-memory';

/** 試す画面だけで使う。本番と同じ指示文と出力の形で、画面の「Claude に聞く」機能を通して読み分ける。 */
type Sample = { json: (input: string, opts?: object) => Promise<unknown> };
class SampleParser implements Parser {
  constructor(private sample: Sample) {}
  async parse(text: string, today: string): Promise<ParseResult> {
    const prompt = `${systemPrompt(today)}\n\n次の JSON Schema に合う JSON だけを返してください。説明は書かないこと。\n${JSON.stringify(SCHEMA)}\n\n営業の報告文:\n${text}`;
    return toResult(await this.sample.json(prompt, { modelTier: 'quick' }));
  }
}

export function makeApp(sample: Sample) {
  const ledger = new MemorySheetsLedger([
    { userId: 'U-aoki', name: '青木', active: true },
    { userId: 'U-inoue', name: '井上', active: true },
    { userId: 'U-taishoku', name: '退職者', active: false },
  ]);
  const deps = { ledger, parser: new SampleParser(sample), now: () => new Date() };
  let seq = 1;
  return {
    send: (userId: string, text: string) => handleText({ userId, messageId: `m${seq++}`, text }, deps),
    rows: () => ledger.list,
  };
}
