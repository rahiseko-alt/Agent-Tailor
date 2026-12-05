import { describe, expect, it} from 'vitest';
import type { Recipient, Template} from '@bulk-personal-send/shared';
import { buildPlan} from './planner.js';

const template: Template = {
subject: '{{対象月}}の報酬表をお送りします',
body: '{{名前}} 様\n{{対象月}}の報酬表（{{ファイル名}}）です。金額は {{金額}} です。',
};

function recipient(partial: Partial<Recipient>): Recipient {
return {
id: 'r1',
name: '青木 さくら',
destination: 'aoki@example.com',
fileName: 'a.pdf',
fields: { '対象月': '2026年11月分', '金額': '52,000円'},
confirmed: false,
...partial,
};
}

describe('buildPlan', () => {
it('renders placeholders from built-in values and extra fields', () => {
const plan = buildPlan([recipient({})], ['a.pdf'], template);
expect(plan.rows[0].subject).toBe('2026年11月分の報酬表をお送りします');
expect(plan.rows[0].body).toContain('青木 さくら 様');
expect(plan.rows[0].body).toContain('金額は 52,000円 です');
expect(plan.rows[0].ready).toBe(true);
expect(plan.placeholders).toEqual(['対象月', '名前', 'ファイル名', '金額']);
});

it('flags an empty destination as review with a reason', () => {
const plan = buildPlan([recipient({ destination: ''})], ['a.pdf'], template);
expect(plan.rows[0].ready).toBe(false);
expect(plan.rows[0].issues).toContain('送り先が空です');
});

it('flags a file that is not in the file list', () => {
const plan = buildPlan([recipient({ fileName: 'missing.pdf'})], ['a.pdf'], template);
expect(plan.rows[0].issues).toContain('ファイル「missing.pdf」がファイル一覧に見つかりません');
});

it('flags a recipient with no file assigned', () => {
const plan = buildPlan([recipient({ fileName: ''})], ['a.pdf'], template);
expect(plan.rows[0].issues).toContain('ファイルが割り当てられていません');
});

it('flags the same file assigned to multiple recipients, on both sides', () => {
const a = recipient({ id: 'r1', name: '青木 さくら'});
const b = recipient({ id: 'r2', name: '伊藤 蓮', destination: 'ito@example.com'});
const plan = buildPlan([a, b], ['a.pdf'], template);
expect(plan.rows[0].issues.some((i) => i.includes('複数の宛先') && i.includes('伊藤 蓮'))).toBe(true);
expect(plan.rows[1].issues.some((i) => i.includes('複数の宛先') && i.includes('青木 さくら'))).toBe(true);
expect(plan.summary.reviewCount).toBe(2);
});

it('flags an empty placeholder value and never guesses it', () => {
const plan = buildPlan(
[recipient({ fields: { '対象月': '2026年11月分', '金額': ''}})],
['a.pdf'],
template,
);
expect(plan.rows[0].issues).toContain('差し込み項目「金額」が空です');
expect(plan.rows[0].body).toContain('金額は  です');
});

it('does not flag fields that the template does not use', () => {
const plan = buildPlan(
[recipient({ fields: { '対象月': '2026年11月分', '金額': '52,000円', '備考': ''}})],
['a.pdf'],
template,
);
expect(plan.rows[0].ready).toBe(true);
});

it('marks preparation complete only when all rows are ready and confirmed', () => {
const done = buildPlan([recipient({ confirmed: true})], ['a.pdf'], template);
expect(done.summary.preparationComplete).toBe(true);

const unconfirmed = buildPlan([recipient({ confirmed: false})], ['a.pdf'], template);
expect(unconfirmed.summary.preparationComplete).toBe(false);

const withIssue = buildPlan([recipient({ confirmed: true, destination: ''})], ['a.pdf'], template);
expect(withIssue.summary.preparationComplete).toBe(false);

const empty = buildPlan([], [], template);
expect(empty.summary.preparationComplete).toBe(false);
});
});
