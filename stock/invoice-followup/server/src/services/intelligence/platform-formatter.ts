import type { FollowUp, FollowUpFormat, FollowUpStage, Invoice } from '@invoice-tailor/shared';
import { analyzeInvoice } from './invoice-analyzer.js';
import { buildContext, stageFor, synthesizeMessage } from './message-synthesizer.js';

// format: last step of the pipeline. Email gets subject + full body, LINE gets the short text.
export function formatFollowUp(invoice: Invoice, format: FollowUpFormat, stage?: FollowUpStage): FollowUp {
  const analysis = analyzeInvoice(invoice);
  const resolvedStage = stage ?? stageFor(analysis);
  const msg = synthesizeMessage(resolvedStage, buildContext(invoice, analysis));
  if (format === 'line') return { stage: resolvedStage, format, body: msg.short };
  return { stage: resolvedStage, format, subject: msg.subject, body: msg.long };
}

export const ALL_STAGES: FollowUpStage[] = ['BEFORE_3', 'DUE_TODAY', 'OVERDUE_7', 'OVERDUE_14'];
