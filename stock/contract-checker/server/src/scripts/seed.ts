import { randomUUID } from 'node:crypto';
import {
  DEFAULT_STANDARD_TERMS,
  type CheckRecord,
} from '@contract-checker/shared';
import { saveStore } from '../lib/store.js';
import { analyzeContract } from '../services/contract-analyzer.js';

const FULL_TEXT = '発注書：ホームページ制作一式。報酬額は330,000円（税込）とします。支払いは検収完了後30日以内に指定口座へ振り込むこと。納期は2027年1月31日までとし、成果物は検収合格をもって納品とする。修正は2回まで無償とし、それ以降は別途協議する。本業務で生じた著作権は制作者に帰属し、第三者へ譲渡しない。業務上知り得た情報は秘密保持の対象とし、第三者に開示しない。着手後に発注者の都合で解約する場合は、進捗分の報酬を支払う。';

const SHORT_TEXT = '制作の件、報酬は20万円でお願いします。納品は来月末まで。支払いは検収後60日以内でお願いします。よろしくお願いいたします。';

function makeRecord(title: string, clientName: string, sourceText: string, daysAgo: number): CheckRecord {
  const analysis = analyzeContract({ title, clientName, sourceText }, DEFAULT_STANDARD_TERMS);
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  const at = d.toISOString();
  return {
    id: randomUUID(),
    title,
    clientName,
    sourceText,
    terms: analysis.terms,
    missingKeys: analysis.missingKeys,
    mismatches: analysis.mismatches,
    questions: analysis.questions,
    status: 'checking',
    decisionNote: '',
    createdAt: at,
    updatedAt: at,
  };
}

// Seed resets the whole store: default standards and two fictional sample records.
const records = [
  makeRecord('ホームページ制作の発注書', '株式会社あおぞら商店', FULL_TEXT, 0),
  makeRecord('チラシ制作の相談メモ', '合同会社みなとデザイン室', SHORT_TEXT, 1),
];
saveStore({ records, standards: DEFAULT_STANDARD_TERMS });
console.log(`seeded ${records.length} check records`);
