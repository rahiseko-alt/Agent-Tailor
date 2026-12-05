import type { FollowUpStage, Invoice} from '@invoice-tailor/shared';
import type { Analysis} from './invoice-analyzer.js';

// budget + retrieve + compress steps are intentionally simple in local mode:
// budget = unpaid amount and due date, retrieve = the invoice itself,
// compress = the few figures the message actually needs.
export interface FollowUpContext {
clientName: string;
issuerName: string;
dueDate: string;
total: number;
unpaid: number;
overdueDays: number;
bankAccount: string;
}

export function buildContext(invoice: Invoice, analysis: Analysis): FollowUpContext {
return {
clientName: invoice.clientName,
issuerName: invoice.issuerName,
dueDate: invoice.dueDate?? '未設定',
total: analysis.total,
unpaid: analysis.unpaid,
overdueDays: analysis.overdueDays,
bankAccount: invoice.bankAccount?? '（振込先未設定）',
};
}

export function stageFor(analysis: Analysis): FollowUpStage {
if (analysis.overdueDays >= 14) return 'OVERDUE_14';
if (analysis.overdueDays >= 7) return 'OVERDUE_7';
if (analysis.daysUntilDue === 0) return 'DUE_TODAY';
return 'BEFORE_3';
}

// synthesize: build the message body (platform-neutral) for a stage.
export function synthesizeMessage(stage: FollowUpStage, ctx: FollowUpContext): { subject: string; long: string; short: string} {
const yen = (n: number) => `${n.toLocaleString('ja-JP')}円`;
switch (stage) {
case 'BEFORE_3':
return {
subject: `${ctx.dueDate}が期限です（${ctx.issuerName}）`,
long: `${ctx.clientName} ご担当者様\n\nいつもお世話になっております、${ctx.issuerName}です。\nご請求金額 ${yen(ctx.total)} のお支払い期限は ${ctx.dueDate} です。\nお振込先: ${ctx.bankAccount}\n行き違いでご入金済みの場合はご容赦ください。よろしくお願いいたします。`,
short: `${ctx.clientName}様、${ctx.issuerName}です。請求 ${yen(ctx.total)} の期限は${ctx.dueDate}です。ご確認をお願いします。`,
};
case 'DUE_TODAY':
return {
subject: `ご請求のご案内（${ctx.issuerName}）`,
long: `${ctx.clientName} ご担当者様\n\nいつもお世話になっております、${ctx.issuerName}です。\nご請求金額 ${yen(ctx.total)} は本日 ${ctx.dueDate} がお支払い期限です。\n未収金額は ${yen(ctx.unpaid)} です。お振込先: ${ctx.bankAccount}\n行き違いでご入金済みの場合はご容赦ください。`,
short: `${ctx.clientName}様、本日が請求 ${yen(ctx.total)} の支払期限です。ご入金のご確認をお願いします。`,
};
case 'OVERDUE_7':
return {
subject: `期限を過ぎております（${ctx.issuerName}）`,
long: `${ctx.clientName} ご担当者様\n\nいつもお世話になっております、${ctx.issuerName}です。\n${ctx.dueDate} 期限のご請求 ${yen(ctx.total)} について、${ctx.overdueDays}日が経過し、未収金額は ${yen(ctx.unpaid)} です。\nご入金のご予定をお知らせいただけますと幸いです。お振込先: ${ctx.bankAccount}\n行き違いでご入金済みの場合はご容赦ください。`,
short: `${ctx.clientName}様、期限${ctx.dueDate}の請求 ${yen(ctx.unpaid)} が未収です。ご入金予定をお知らせください。`,
};
case 'OVERDUE_14':
return {
subject: `未収金額のご案内（${ctx.issuerName}）`,
long: `${ctx.clientName} ご担当者様\n\nいつもお世話になっております、${ctx.issuerName}です。\n${ctx.dueDate} 期限のご請求について、${ctx.overdueDays}日が経過し、未収金額は ${yen(ctx.unpaid)} です。\n至急ご入金いただくか、ご事情がある場合はご連絡をお願いいたします。お振込先: ${ctx.bankAccount}\n行き違いでご入金済みの場合はご容赦ください。`,
short: `${ctx.clientName}様、重要: 期限${ctx.dueDate}の請求 ${yen(ctx.unpaid)} が${ctx.overdueDays}日超過しています。至急ご連絡をお願いします。`,
};
}
}
