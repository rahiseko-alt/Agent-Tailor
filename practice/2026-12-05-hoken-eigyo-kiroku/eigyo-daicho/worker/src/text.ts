import { COMMANDS, CONFIG } from './config';

/** 全角半角・空白・敬称の違いをそろえ、同じ顧客を同じ文字列にする。 */
export function normalizeName(name: string): string {
  let s = name.normalize('NFKC').replace(/\s+/g, '');
  let changed = true;
  while (changed) {
    changed = false;
    for (const h of CONFIG.honorifics) {
      if (s.length > h.length && s.endsWith(h)) {
        s = s.slice(0, -h.length);
        changed = true;
      }
    }
  }
  return s.replace(/^(株式会社|有限会社|\(株\)|\(有\))/, '').replace(/(株式会社|有限会社|\(株\)|\(有\))$/, '');
}

/** 健康の情報らしい言葉を含むか。含めば、その言葉を返す。 */
/** カタカナをひらがなに直す（「ガン」と「がん」を同じに見るため）。 */
export function toHiragana(s: string): string {
  return s.replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
}

export function findHealthWords(text: string): string[] {
  let t = toHiragana(text.normalize('NFKC'));
  for (const re of CONFIG.healthExceptions) t = t.replace(re, '　');
  return CONFIG.healthWords.filter((w) => t.includes(w));
}

export type Intent =
  | { kind: 'help' }
  | { kind: 'overdue' }
  | { kind: 'undo' }
  | { kind: 'lookup'; name: string }
  | { kind: 'report'; text: string };

/**
 * 送られた文が何の頼みかを決める。
 * 引く: 「田中様は？」「田中？」「検索 田中」。それ以外の文は報告として記録する。
 */
export function detectIntent(raw: string): Intent {
  const text = raw.normalize('NFKC').trim();
  const bare = text.replace(/[。.!！\s]+$/g, '');
  if ((COMMANDS.help as readonly string[]).includes(bare.toLowerCase())) return { kind: 'help' };
  if ((COMMANDS.overdue as readonly string[]).includes(bare)) return { kind: 'overdue' };
  if ((COMMANDS.undo as readonly string[]).includes(bare)) return { kind: 'undo' };
  const search = bare.match(/^(?:検索|けんさく)[\s:：]*(.+)$/);
  if (search) return { kind: 'lookup', name: search[1].trim() };
  const ask = bare.match(/^([^\s。、,，]{1,20}?)(?:は|って)?(?:どう|どうなってる|どうなった)?[?？]$/);
  if (ask) return { kind: 'lookup', name: ask[1] };
  return { kind: 'report', text: raw.trim() };
}

/** LINE の1通に収まるよう切る。 */
export function clip(text: string, max = CONFIG.maxReplyChars): string {
  return text.length <= max ? text : text.slice(0, max - 20) + '\n…（長いので省略しました）';
}
