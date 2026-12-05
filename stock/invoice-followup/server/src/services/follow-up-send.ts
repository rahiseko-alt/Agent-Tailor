import { randomUUID } from 'node:crypto';
import type {
  FollowUpStage, Invoice, SendHistoryEntry, SmtpSettings,
} from '@invoice-tailor/shared';
import { formatFollowUp } from './intelligence/platform-formatter.js';
import type { OutgoingMail, SentMail } from './mail-sender.js';

// The store access and the mail transport are injected so the send flow
// (including its locking) can be tested without a real SMTP server.
export interface FollowUpSendStore {
  loadInvoices(): Invoice[];
  saveInvoices(invoices: Invoice[]): void;
}

export type SendMailFn = (settings: SmtpSettings, mail: OutgoingMail) => Promise<SentMail>;

export type FollowUpSendResult =
  | { kind: 'sent'; invoice: Invoice }
  | { kind: 'not-found' }
  | { kind: 'already-sent' }
  | { kind: 'in-progress' }
  | { kind: 'send-failed'; error: unknown };

// A 'sending' entry older than this is treated as abandoned (the process
// died mid-send) and no longer blocks a new attempt.
export const SEND_LOCK_STALE_MS = 5 * 60 * 1000;

function isStaleLock(entry: SendHistoryEntry, nowMs: number): boolean {
  return entry.status === 'sending' && nowMs - Date.parse(entry.sentAt) > SEND_LOCK_STALE_MS;
}

function sameTarget(entry: SendHistoryEntry, stage: FollowUpStage, to: string): boolean {
  return entry.format === 'email' && entry.stage === stage && entry.to === to;
}

// Sends one follow-up email with a duplicate-send lock. The lock is a
// send-history entry with status 'sending', written to the store BEFORE the
// mail goes out. Everything up to the save below is synchronous, so a
// concurrent request for the same invoice/stage/address can only ever
// observe the lock and be refused; it can never pass the same check. On
// success the lock entry is replaced by the completed 'sent' entry; on
// failure it is removed, so the user can retry.
export async function sendFollowUpWithLock(args: {
  store: FollowUpSendStore;
  sendMail: SendMailFn;
  invoiceId: string;
  settings: SmtpSettings;
  to: string;
  stage?: FollowUpStage;
  resend?: boolean;
}): Promise<FollowUpSendResult> {
  const { store, invoiceId, settings, to } = args;
  const invoices = store.loadInvoices();
  const index = invoices.findIndex((i) => i.id === invoiceId);
  if (index < 0) return { kind: 'not-found' };
  const invoice = invoices[index];

  const followUp = formatFollowUp(invoice, 'email', args.stage);
  const stage = followUp.stage;
  const nowMs = Date.now();
  const history = invoice.sendHistory ?? [];

  const inProgress = history.some(
    (h) => sameTarget(h, stage, to) && h.status === 'sending' && !isStaleLock(h, nowMs),
  );
  if (inProgress) return { kind: 'in-progress' };

  const alreadySent = history.some(
    (h) => sameTarget(h, stage, to) && h.status !== 'sending',
  );
  if (alreadySent && !args.resend) return { kind: 'already-sent' };

  const subject = followUp.subject ?? 'ご請求のご案内';
  const lockEntry: SendHistoryEntry = {
    id: randomUUID(),
    sentAt: new Date(nowMs).toISOString(),
    stage,
    format: 'email',
    to,
    subject,
    status: 'sending',
  };
  invoice.sendHistory = [
    ...history.filter((h) => !isStaleLock(h, nowMs)),
    lockEntry,
  ];
  invoice.updatedAt = new Date(nowMs).toISOString();
  store.saveInvoices(invoices);

  let sent: SentMail;
  try {
    sent = await args.sendMail(settings, { to, subject, text: followUp.body });
  } catch (error) {
    // Release the lock so a retry is possible once the cause is fixed.
    const fresh = store.loadInvoices();
    const freshIndex = fresh.findIndex((i) => i.id === invoiceId);
    if (freshIndex >= 0) {
      fresh[freshIndex].sendHistory = (fresh[freshIndex].sendHistory ?? [])
        .filter((h) => h.id !== lockEntry.id);
      fresh[freshIndex].updatedAt = new Date().toISOString();
      store.saveInvoices(fresh);
    }
    return { kind: 'send-failed', error };
  }

  // The send may have taken a while: reload the latest store and complete
  // only the lock entry, so concurrent edits made during the send survive.
  const fresh = store.loadInvoices();
  const freshIndex = fresh.findIndex((i) => i.id === invoiceId);
  if (freshIndex < 0) return { kind: 'not-found' };
  const target = fresh[freshIndex];
  const doneEntry: SendHistoryEntry = {
    ...lockEntry,
    sentAt: new Date().toISOString(),
    status: 'sent',
    ...(sent.messageId ? { messageId: sent.messageId } : {}),
    ...(sent.previewUrl ? { previewUrl: sent.previewUrl } : {}),
  };
  target.sendHistory = (target.sendHistory ?? []).map((h) => (h.id === lockEntry.id ? doneEntry : h));
  target.updatedAt = new Date().toISOString();
  store.saveInvoices(fresh);
  return { kind: 'sent', invoice: target };
}
