import { describe, expect, it } from 'vitest';
import { isValidIsoDate, shortDate, todayLocal } from '../src/dates';
import { checkEntries } from '../src/parse';
import { detectIntent, findHealthWords, normalizeName } from '../src/text';

describe('顧客名をそろえる', () => {
  it('敬称・全角半角・空白の違いを同じにする', () => {
    expect(normalizeName('田中様')).toBe('田中');
    expect(normalizeName('田中 さん')).toBe('田中');
    expect(normalizeName('ﾀﾅｶ様')).toBe(normalizeName('タナカ'));
    expect(normalizeName('佐藤商店御中')).toBe('佐藤商店');
    expect(normalizeName('株式会社 山田工務店')).toBe('山田工務店');
  });
  it('敬称だけの名前は消さない', () => {
    expect(normalizeName('様')).toBe('様');
  });
});

describe('頼みの見分け', () => {
  it.each([
    ['使い方', 'help'],
    ['期限切れ', 'overdue'],
    ['一覧', 'overdue'],
    ['取り消し', 'undo'],
    ['田中様は？', 'lookup'],
    ['田中?', 'lookup'],
    ['検索 佐藤商店', 'lookup'],
    ['田中様宅訪問。自動車保険の更新を案内、来週火曜に見積を持参', 'report'],
    ['田中様、見積の件どうしますか？と聞かれた。来週回答', 'report'],
  ])('%s → %s', (text, kind) => {
    expect(detectIntent(text).kind).toBe(kind);
  });
  it('引く名前を取り出す', () => {
    expect(detectIntent('田中様は？')).toEqual({ kind: 'lookup', name: '田中様' });
    expect(detectIntent('検索：佐藤商店')).toEqual({ kind: 'lookup', name: '佐藤商店' });
  });
});

describe('健康の情報', () => {
  it('病気・通院・けがなどを見つける', () => {
    expect(findHealthWords('鈴木様、来月入院予定とのこと')).toEqual(['入院']);
    expect(findHealthWords('高橋様、腰痛で通院中')).toEqual(['通院', '腰痛']);
    expect(findHealthWords('伊藤様、先月骨折したそう')).toEqual(['骨折']);
    expect(findHealthWords('木村様はがんが見つかったとのこと')).toEqual(['がん']);
  });
  it.each([
    '林様、精神疾患で休職中',
    '森様、うつ病で通っている',
    '遠藤様 ガンが見つかった',
    'ガンの家系なので心配とのこと',
    '藤井様 うつで休職',
    '前田様、障がいのある息子さんの将来が心配',
    '岡田様、メンタル不調で休職中',
    '後藤様、心療内科に通っている',
    '長谷川様、父親が脳卒中で倒れた',
    '村上様、透析を受けている',
    '近藤様、血糖値が高いと言われた',
    '石井様、ヘルニアでリハビリ中',
    '坂本様、母親が要支援になった',
    '青山様、人間ドックで引っかかった',
  ])('健康の情報を見逃さない: %s', (t) => {
    expect(findHealthWords(t).length).toBeGreaterThan(0);
  });
  it.each([
    '田中様宅訪問。自動車保険の更新を案内',
    '高橋様にがん保険を案内、来週回答',
    '佐藤様、がんばって検討するとのこと',
    '告知書を回収。来週提出',
    '中村様、医療保険と入院給付金の説明',
    '小林様に介護保険のパンフを渡した',
    '鈴木様、三大疾病保険の案内',
    '保険診断をした。来週提案',
    '保障診断の結果を説明',
    'がん診断一時金と入院一時金の説明',
    '建物の障害物の確認（火災保険）',
    'うつわ店の店舗総合保険を更新',
    '出産給付金の説明',
    '自宅の耐震診断の結果を見て地震保険を検討',
    '病院の院長に医師賠償保険を案内',
    'システム障害で返信が遅れた',
    '医薬品メーカーに転職したとのこと',
    '薬師寺の近くの店舗',
    'うつわを扱う店の火災保険',
    '書類をうつして持参',
    'クリニックの開業で火災保険の相談',
    '山田病院様に団体保険の提案',
    'さくら病院 事務長と面談',
    '伊藤薬品様 PL保険の更新',
    '佐藤農園様 農薬散布ドローンの保険',
    '火薬の保管庫の火災保険',
    '病気やけがに備える医療保険を提案',
    'ペットの病気に備える保険',
    '健康診断の結果で保険料が安くなる保険を案内',
    '診断書の取り寄せ方を説明',
    '要介護認定の仕組みを説明',
    '事故の相手方の治療費の件で保険会社に連絡',
    '体調万全とのこと',
    '出産祝いを渡した',
    'けがわの買取店の店舗保険',
  ])('保険の商品名・仕事の言葉は止めない: %s', (t) => {
    expect(findHealthWords(t)).toEqual([]);
  });
  it.each(['斎藤様、来月出産予定', '清水様、ご主人が要介護3', '吉田様、ふさぎこんでいる'])(
    '紛らわしい言い方は一覧では止めず、AI の判定に任せる: %s',
    (t) => {
      expect(findHealthWords(t)).toEqual([]);
    },
  );
});

describe('日付', () => {
  it('日本時間の今日', () => {
    expect(todayLocal(new Date('2026-12-04T15:30:00Z'))).toBe('2026-12-05');
    expect(todayLocal(new Date('2026-12-04T14:59:00Z'))).toBe('2026-12-04');
  });
  it('実在しない日付を落とす', () => {
    expect(isValidIsoDate('2026-02-30')).toBe(false);
    expect(isValidIsoDate('2026-12-09')).toBe(true);
    expect(isValidIsoDate('12/9')).toBe(false);
  });
  it('表示', () => expect(shortDate('2026-12-09')).toBe('12/9（水）'));
});

describe('AI の結果を確かめる', () => {
  const today = '2026-12-05';
  it('次にやることと日付がそろえば「未」', () => {
    const [e] = checkEntries([{ customer: '田中様', did: '更新案内', next: '見積持参', nextDate: '2026-12-08' }], today);
    expect(e.status).toBe('未');
  });
  it('日付が無ければ「要確認」', () => {
    const [e] = checkEntries([{ customer: '鈴木様', did: '電話・不在', next: '折り返し待ち', nextDate: '' }], today);
    expect(e.status).toBe('要確認');
    expect(e.note).toContain('次にやる日');
  });
  it('ありえない日付・形の違う日付は捨てて「要確認」', () => {
    for (const d of ['2031-01-01', '2026-13-01', '来週']) {
      const [e] = checkEntries([{ customer: 'A', did: 'x', next: 'y', nextDate: d }], today);
      expect(e.status).toBe('要確認');
      expect(e.nextDate).toBe('');
    }
  });
  it('次にやることが無ければ「済」', () => {
    const [e] = checkEntries([{ customer: '山田様', did: '契約完了', next: '', nextDate: '2026-12-08' }], today);
    expect(e).toMatchObject({ status: '済', nextDate: '' });
  });
  it('顧客名の無い行は捨てる', () => {
    expect(checkEntries([{ customer: ' ', did: 'x', next: '', nextDate: '' }], today)).toEqual([]);
  });
});

describe('記録日時は日本時間', () => {
  it('朝9時前（世界標準時では前日）でも日本の日付で残す', async () => {
    const { nowLocal } = await import('../src/dates');
    expect(nowLocal(new Date('2026-12-04T22:30:00Z'))).toBe('2026-12-05T07:30:00+09:00');
  });
});
