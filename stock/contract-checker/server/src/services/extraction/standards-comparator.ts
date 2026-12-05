import {
  type ExtractedTerm,
  type Mismatch,
  type StandardTerms,
  type TermKey,
} from '@contract-checker/shared';

/**
 * 抜き出した条件を、自分の標準条件と照らし合わせる。
 * 数値で比べられる項目（支払の日数、修正の回数）は数値で比べ、
 * 権利と解約は語句の向き（譲渡するか、無償解約か）で比べる。
 * 書かれていない項目はここでは扱わない（未記載は gap 側の担当）。
 */
export function compareWithStandards(
  terms: ExtractedTerm[],
  standards: StandardTerms,
): Mismatch[] {
  const mismatches: Mismatch[] = [];
  const byKey = new Map<TermKey, ExtractedTerm>(terms.map((t) => [t.key, t]));

  const payment = byKey.get('paymentDue');
  if (payment?.found && !payment.uncertain) {
    if (payment.metric === null) {
      mismatches.push({
        key: 'paymentDue',
        contractValue: payment.value ?? '',
        standardValue: `納品・検収後${standards.paymentDueDays}日以内`,
        note: '支払期日は書かれていますが、何日以内かが読み取れません（要確認）',
      });
    } else if (payment.metric > standards.paymentDueDays) {
      mismatches.push({
        key: 'paymentDue',
        contractValue: `${payment.metric}日以内`,
        standardValue: `納品・検収後${standards.paymentDueDays}日以内`,
        note: '標準より支払いが遅い条件です',
      });
    }
  }

  const revision = byKey.get('revisionScope');
  if (revision?.found && !revision.uncertain) {
    if (revision.metric !== null && revision.metric >= 9999) {
      mismatches.push({
        key: 'revisionScope',
        contractValue: '修正は無制限',
        standardValue: `無償の修正は${standards.maxRevisions}回まで`,
        note: '標準を超える修正範囲です',
      });
    } else if (revision.metric !== null && revision.metric > standards.maxRevisions) {
      mismatches.push({
        key: 'revisionScope',
        contractValue: `修正は${revision.metric}回まで`,
        standardValue: `無償の修正は${standards.maxRevisions}回まで`,
        note: '標準より多い修正回数です',
      });
    }
  }

  const rights = byKey.get('rights');
  if (rights?.found && !rights.uncertain && rights.excerpt && !standards.allowRightsTransfer) {
    const negated = /譲渡しない|譲渡しません|移転しない/.test(rights.excerpt);
    const transfers = /譲渡(する|します|した)|権利を移転/.test(rights.excerpt);
    if (transfers && !negated) {
      mismatches.push({
        key: 'rights',
        contractValue: rights.value ?? '',
        standardValue: '著作権は譲渡しない',
        note: '標準では受け入れていない権利の譲渡が含まれています',
      });
    }
  }

  const cancellation = byKey.get('cancellation');
  if (cancellation?.found && !cancellation.uncertain && cancellation.excerpt && standards.cancellationRequiresProgressPayment) {
    if (/支払わない|無償で解約|報酬なし/.test(cancellation.excerpt)) {
      mismatches.push({
        key: 'cancellation',
        contractValue: cancellation.value ?? '',
        standardValue: '着手後の解約は進捗分の支払いが必要',
        note: '進捗分の支払いがない解約条件です',
      });
    }
  }

  return mismatches;
}
