import { describe, expect, it } from 'vitest';
import type { Invoice, SmtpSettings } from '@invoice-tailor/shared';
import {
  sendFollowUpWithLock, type FollowUpSendStore, type SendMailFn,
} from './follow-up-send.js';
import type { OutgoingMail } from './mail-sender.js';

const settings: SmtpSettings = {
  host: 'smtp.example.com',
  port: 587,
  user: 'user@example.com',
  password: 'secret',
  fromName: '差出人',
  fromAddress: 'user@example.com',
};

function makeInvoice(): Invoice {
  return {
    id: 'inv-1',
    clientName: '株式会社あおぞら商店',
    clientContact: 'keiri@example.com',
    issuerName: 'サンプル個人事業主',
    issueDate: '2026-12-01',
    dueDate: '2026-12-15',
    sentAt: '2026-12-01',
    lines: [{ description: '作業', quantity: 1, unitPrice: 80000, taxRate: 10 }],
    payments: [],
    sendHistory: [],
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  };
}

// In-memory store with the same copy-on-read behaviour as the file store:
// every load returns fresh objects parsed from the saved JSON.
function makeStore(invoices: Invoice[]): FollowUpSendStore & { saved: () => Invoice[] } {
  let data = JSON.stringify(invoices);
  return {
    loadInvoices: () => JSON.parse(data) as Invoice[],
    saveInvoices: (next) => { data = JSON.stringify(next); },
    saved: () => JSON.parse(data) as Invoice[],
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

const okMail: SendMailFn = async () => ({ messageId: 'msg-1' });

describe('sendFollowUpWithLock', () => {
  it('sends once and records a completed history entry', async () => {
    const store = makeStore([makeInvoice()]);
    const result = await sendFollowUpWithLock({
      store, sendMail: okMail, invoiceId: 'inv-1', settings,
      to: 'keiri@example.com', stage: 'OVERDUE_7',
    });
    expect(result.kind).toBe('sent');
    const history = store.saved()[0].sendHistory;
    expect(history).toHaveLength(1);
    expect(history[0].status).toBe('sent');
    expect(history[0].messageId).toBe('msg-1');
  });

  it('refuses a second send of the same stage unless resend is set', async () => {
    const store = makeStore([makeInvoice()]);
    const args = {
      store, sendMail: okMail, invoiceId: 'inv-1', settings,
      to: 'keiri@example.com', stage: 'OVERDUE_7' as const,
    };
    expect((await sendFollowUpWithLock(args)).kind).toBe('sent');
    expect((await sendFollowUpWithLock(args)).kind).toBe('already-sent');
    expect((await sendFollowUpWithLock({ ...args, resend: true })).kind).toBe('sent');
    expect(store.saved()[0].sendHistory).toHaveLength(2);
  });

  it('blocks a concurrent send while the first one is still in flight', async () => {
    const store = makeStore([makeInvoice()]);
    const gate = deferred<{ messageId: string }>();
    let calls = 0;
    const slowMail: SendMailFn = async (_s, _mail: OutgoingMail) => {
      calls += 1;
      return gate.promise;
    };
    const args = {
      store, sendMail: slowMail, invoiceId: 'inv-1', settings,
      to: 'keiri@example.com', stage: 'OVERDUE_7' as const,
    };
    // The first call runs synchronously up to the mail send, so the lock is
    // already saved when the second call starts.
    const first = sendFollowUpWithLock(args);
    const second = await sendFollowUpWithLock(args);
    expect(second.kind).toBe('in-progress');
    gate.resolve({ messageId: 'msg-slow' });
    expect((await first).kind).toBe('sent');
    expect(calls).toBe(1);
    const history = store.saved()[0].sendHistory;
    expect(history).toHaveLength(1);
    expect(history[0].status).toBe('sent');
  });

  it('releases the lock when the send fails, so a retry can go through', async () => {
    const store = makeStore([makeInvoice()]);
    const failingMail: SendMailFn = async () => { throw new Error('SMTP down'); };
    const args = {
      store, invoiceId: 'inv-1', settings,
      to: 'keiri@example.com', stage: 'OVERDUE_7' as const,
    };
    const failed = await sendFollowUpWithLock({ ...args, sendMail: failingMail });
    expect(failed.kind).toBe('send-failed');
    expect(store.saved()[0].sendHistory).toHaveLength(0);
    const retried = await sendFollowUpWithLock({ ...args, sendMail: okMail });
    expect(retried.kind).toBe('sent');
  });

  it('ignores an abandoned lock left by a crashed send', async () => {
    const invoice = makeInvoice();
    invoice.sendHistory = [{
      id: 'old-lock',
      sentAt: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
      stage: 'OVERDUE_7',
      format: 'email',
      to: 'keiri@example.com',
      subject: 'ご請求のご案内',
      status: 'sending',
    }];
    const store = makeStore([invoice]);
    const result = await sendFollowUpWithLock({
      store, sendMail: okMail, invoiceId: 'inv-1', settings,
      to: 'keiri@example.com', stage: 'OVERDUE_7',
    });
    expect(result.kind).toBe('sent');
    const history = store.saved()[0].sendHistory;
    expect(history).toHaveLength(1);
    expect(history[0].status).toBe('sent');
  });

  it('returns not-found for an unknown invoice', async () => {
    const store = makeStore([makeInvoice()]);
    const result = await sendFollowUpWithLock({
      store, sendMail: okMail, invoiceId: 'missing', settings,
      to: 'keiri@example.com', stage: 'OVERDUE_7',
    });
    expect(result.kind).toBe('not-found');
  });
});
