import type {
Booking,
GuideMessage,
ReminderMessage,
Settings,
Slot,
} from '@schedule-tailor/shared';
import { formatWhen} from './time-utils.js';

// synthesize: 案内文（候補日時の一覧）と前日リマインド文を組み立てる。
// 送信はしない。画面でコピーして使う前提で、メール形式とLINE形式の2形式を返す。

export function synthesizeGuide(
settings: Settings,
counterpartName: string,
slots: Slot[],
): GuideMessage {
const sorted = [...slots].sort((a, b) =>
a.date === b.date? (a.startTime < b.startTime? -1: 1): a.date < b.date? -1: 1,
);
const needsCheck: string[] = [];
if (sorted.length === 0) needsCheck.push('候補の枠が選ばれていません');
const candidateLines = sorted.map((s, i) => `${i + 1}. ${formatWhen(s)}「${s.title}」`);
const firstTitle = sorted[0]?.title?? '打ち合わせ';

const emailBody = [
`${counterpartName} 様`,
'',
`お世話になっております。${settings.businessName}の${settings.ownerName}です。`,
`「${firstTitle}」の日程について、下記の候補からご都合のよい日時をお知らせください。`,
'',
...candidateLines,
'',
'ご都合がつかない場合は、ご希望の日時をお知らせいただければ調整いたします。',
'よろしくお願いいたします。',
'',
settings.signature,
].join('\n');

const lineBody = [
`${counterpartName}様、お世話になっております。${settings.businessName}です。`,
`「${firstTitle}」の候補日時です。ご都合のよい番号でお返事ください。`,
...candidateLines,
'どれも難しい場合は、ご希望の日時を教えてください。',
].join('\n');

return {
email: { body: emailBody, subject: `【日程調整】${firstTitle}の候補日時のご案内` },
line: { body: lineBody},
needsCheck,
};
}

export function synthesizeReminder(settings: Settings, booking: Booking): ReminderMessage {
const needsCheck: string[] = [];
if (!booking.contact.trim()) {
needsCheck.push('連絡先が未入力です。送る前に連絡先を要確認です');
}
if (booking.status!== 'confirmed') {
needsCheck.push('まだ確定していません。確定してから送るか、文面を要確認です');
}
const when = formatWhen(booking);
const emailBody = [
`${booking.counterpartName} 様`,
'',
`お世話になっております。${settings.businessName}の${settings.ownerName}です。`,
`明日の予定のご連絡です。`,
'',
`${when}「${booking.title}」`,
'',
'ご都合に変更がありましたら、このメールへご返信ください。',
'よろしくお願いいたします。',
'',
settings.signature,
].join('\n');
const lineBody = [
`${booking.counterpartName}様、お世話になっております。${settings.businessName}です。`,
`明日の予定のリマインドです。${when}「${booking.title}」でお待ちしています。`,
'変更がありましたらお知らせください。',
].join('\n');
return {
email: { body: emailBody, subject: `【明日の予定】${booking.title}（${booking.date} ${booking.startTime}〜）` },
line: { body: lineBody},
needsCheck,
};
}
