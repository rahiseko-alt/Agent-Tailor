import { describe, expect, it } from 'vitest';
import { extractTerms } from './term-extractor.js';

const FULL_TEXT = '発注書：ホームページ制作一式。報酬額は330,000円（税込）とします。支払いは検収完了後30日以内に指定口座へ振り込むこと。納期は2027年1月31日までとし、成果物は検収合格をもって納品とする。修正は2回まで無償とし、それ以降は別途協議する。本業務で生じた著作権は制作者に帰属し、第三者へ譲渡しない。業務上知り得た情報は秘密保持の対象とし、第三者に開示しない。着手後に発注者の都合で解約する場合は、進捗分の報酬を支払う。';

function byKey(text: string) {
  return new Map(extractTerms(text).map((t) => [t.key, t]));
}

describe('extractTerms', () => {
  it('そろった文章から7項目すべてを抜き出す', () => {
    const terms = byKey(FULL_TEXT);
    for (const key of ['amount', 'paymentDue', 'deliveryDue', 'revisionScope', 'rights', 'nda', 'cancellation'] as const) {
      expect(terms.get(key)?.found).toBe(true);
    }
  });

  it('報酬額は数値に直して拾う（万円も円に直す）', () => {
    expect(byKey(FULL_TEXT).get('amount')?.value).toBe('330,000円（税込）');
    expect(byKey('報酬は20万円でお願いします。').get('amount')?.metric).toBe(200000);
  });

  it('支払期日は日数を指標として拾う', () => {
    expect(byKey(FULL_TEXT).get('paymentDue')?.metric).toBe(30);
  });

  it('修正の回数を指標として拾い、無制限は大きな数になる', () => {
    expect(byKey(FULL_TEXT).get('revisionScope')?.metric).toBe(2);
    expect(byKey('修正は無制限に対応します。').get('revisionScope')?.metric).toBeGreaterThan(100);
  });

  it('書かれていない項目は found: false になる', () => {
    const terms = byKey('制作の件、報酬は20万円でお願いします。納品は来月末まで。');
    expect(terms.get('amount')?.found).toBe(true);
    expect(terms.get('deliveryDue')?.found).toBe(true);
    expect(terms.get('rights')?.found).toBe(false);
    expect(terms.get('nda')?.found).toBe(false);
    expect(terms.get('cancellation')?.found).toBe(false);
  });

  it('空の文章でも落ちず、全項目が未検出になる', () => {
    const terms = extractTerms('');
    expect(terms).toHaveLength(7);
    expect(terms.every((t) => !t.found)).toBe(true);
  });
});

describe('誤判定しやすい文章の扱い', () => {
  it('a: 報酬が別途協議なら、交通費の金額を報酬額として拾わない', () => {
    const terms = byKey('報酬は別途協議し、交通費は5,000円とする');
    const amount = terms.get('amount');
    expect(amount?.metric).toBeNull();
    expect(amount?.value).toBe('未確定（別途協議）');
    expect(amount?.uncertain).toBe(true);
  });

  it('b: 「納品後30日以内に支払う」は支払条件であり、納期として拾わない', () => {
    const terms = byKey('納品後30日以内に支払う');
    expect(terms.get('paymentDue')?.found).toBe(true);
    expect(terms.get('paymentDue')?.metric).toBe(30);
    expect(terms.get('deliveryDue')?.found).toBe(false);
  });

  it('c: 「修正回数は無制限ではない」は無制限と判定しない', () => {
    const terms = byKey('修正回数は無制限ではない');
    const revision = terms.get('revisionScope');
    expect(revision?.found).toBe(true);
    expect(revision?.metric).toBeNull();
    expect(revision?.value).toBe('制限あり（詳細は要確認）');
    expect(revision?.uncertain).toBe(true);
  });

  it('c2: 否定のない「無制限」は従来どおり無制限として拾う', () => {
    expect(byKey('修正は無制限に対応します。').get('revisionScope')?.metric).toBe(9999);
  });

  it('d: 「秘密保持条件は別途定める」は内容が別途であることを区別して出す', () => {
    const terms = byKey('秘密保持条件は別途定める');
    const nda = terms.get('nda');
    expect(nda?.found).toBe(true);
    expect(nda?.value).toBe('記載あり（内容は別途・要確認）');
    expect(nda?.uncertain).toBe(true);
  });

  it('未確定の項目は要確認（missingKeys）に回る', () => {
    const terms = extractTerms('報酬は別途協議し、交通費は5,000円とする。秘密保持条件は別途定める。');
    const keys = terms.filter((t) => !t.found || t.uncertain).map((t) => t.key);
    expect(keys).toContain('amount');
    expect(keys).toContain('nda');
  });
});
