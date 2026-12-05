import { describe, expect, it } from 'vitest';
import { extractTerms } from './term-extractor.js';
import { detectMissing, missingMessages } from './gap-detector.js';

describe('detectMissing', () => {
  it('書かれていない項目だけを未記載として出す', () => {
    const terms = extractTerms('制作の件、報酬は20万円でお願いします。納品は来月末まで。');
    const missing = detectMissing(terms);
    expect(missing).toContain('rights');
    expect(missing).toContain('nda');
    expect(missing).toContain('cancellation');
    expect(missing).toContain('paymentDue');
    expect(missing).toContain('revisionScope');
    expect(missing).not.toContain('amount');
    expect(missing).not.toContain('deliveryDue');
  });

  it('未記載の文面は「要確認」を含む', () => {
    const messages = missingMessages(['nda']);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('秘密保持');
    expect(messages[0]).toContain('要確認');
  });

  it('全部そろっていれば未記載は空', () => {
    const terms = extractTerms('報酬は100,000円。支払いは検収後30日以内。納期は来月末まで。修正は2回まで。著作権は制作者に帰属する。秘密保持を守る。解約時は進捗分を支払う。');
    expect(detectMissing(terms)).toEqual([]);
  });
});
