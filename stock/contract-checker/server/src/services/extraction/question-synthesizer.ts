import {
TERM_LABELS,
type Mismatch,
type QuestionDraft,
type StandardTerms,
type TermKey,
} from '@contract-checker/shared';

/**
* 未記載の条件と、標準と違う条件について、
* 相手へ確かめる文の下書きを作る。送信はしない（コピーして使う）。
*/
export function synthesizeQuestions(input: {
title: string;
clientName: string;
missing: TermKey[];
mismatches: Mismatch[];
standards: StandardTerms;
}): { email: QuestionDraft; short: string} {
const { title, clientName, missing, mismatches, standards} = input;
const items: string[] = [];

for (const key of missing) {
items.push(`・${TERM_LABELS[key]}について、記載がないか、内容が確定していませんでした。ご条件を教えてください。`);
}
for (const m of mismatches) {
items.push(`・${TERM_LABELS[m.key]}について、書面では「${m.contractValue}」となっていましたが、当方の標準は「${m.standardValue}」です。ご相談できますでしょうか。`);
}

const subject = `${title}の条件について`;
if (items.length === 0) {
return {
email: {
subject,
body: `${clientName? `${clientName} ご担当者様`: 'ご担当者様'}\n\n${title}の条件を確認しました。不足や標準との違いはありませんでした。\n\n${standards.businessName}`,
},
short: `${title}の条件を確認しました。不足や標準との違いはありませんでした。`,
};
}

const body = [
clientName? `${clientName} ご担当者様`: 'ご担当者様',
'',
`${title}について、受注前に次の点を確認させてください。`,
'',
...items,
'',
'お手数ですが、ご確認をお願いいたします。',
'',
standards.businessName,
].join('\n');

const short = [`${title}の確認です。`,...items, 'ご確認をお願いいたします。'].join('\n');
return { email: { subject, body}, short};
}
