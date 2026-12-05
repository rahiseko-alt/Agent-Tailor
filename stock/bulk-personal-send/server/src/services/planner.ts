import {
  extractPlaceholders,
  type PlanResult, type PlanRow, type Recipient, type Template,
} from '@bulk-personal-send/shared';
import { BUILTIN_PLACEHOLDERS } from '../config.js';

// 宛先1件分の差し込み値を組み立てる。組み込み項目（名前・送り先・
// ファイル名）は宛先の基本情報から、それ以外は差し込み項目から取る。
// 値が無いキーは空文字にし、推測で埋めることはしない（検査で要確認になる）。
function valueFor(recipient: Recipient, key: string): string {
  if (key === '名前') return recipient.name;
  if (key === '送り先') return recipient.destination;
  if (key === 'ファイル名') return recipient.fileName;
  return recipient.fields[key] ?? '';
}

function render(text: string, recipient: Recipient): string {
  return text.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (_all, key: string) => valueFor(recipient, key.trim()));
}

// 対応付け・差し込み・検査を行う。検査の観点:
// - 送り先が空
// - ファイルが割り当てられていない
// - 割り当てたファイルがファイル一覧に無い
// - 同じファイルが複数の宛先に割り当てられている
// - ひな形の差し込み項目の値が空（ひな形で使われていない項目は対象外）
export function buildPlan(recipients: Recipient[], files: string[], template: Template): PlanResult {
  const placeholders = [...new Set([
    ...extractPlaceholders(template.subject),
    ...extractPlaceholders(template.body),
  ])];

  // ファイル名 → そのファイルを割り当てられた宛先一覧。
  const byFile = new Map<string, { id: string; name: string }[]>();
  for (const r of recipients) {
    if (!r.fileName) continue;
    const list = byFile.get(r.fileName) ?? [];
    list.push({ id: r.id, name: r.name });
    byFile.set(r.fileName, list);
  }

  const rows: PlanRow[] = recipients.map((r) => {
    const issues: string[] = [];
    if (!r.destination.trim()) issues.push('送り先が空です');
    if (!r.fileName.trim()) {
      issues.push('ファイルが割り当てられていません');
    } else {
      if (!files.includes(r.fileName)) {
        issues.push(`ファイル「${r.fileName}」がファイル一覧に見つかりません`);
      }
      const shared = byFile.get(r.fileName) ?? [];
      if (shared.length > 1) {
        const others = shared.filter((e) => e.id !== r.id).map((e) => e.name);
        issues.push(`ファイル「${r.fileName}」が複数の宛先（${others.join('、')}）にも割り当てられています`);
      }
    }
    for (const key of placeholders) {
      if (BUILTIN_PLACEHOLDERS.includes(key)) continue; // 基本情報は上の検査で扱う
      if (!valueFor(r, key).trim()) issues.push(`差し込み項目「${key}」が空です`);
    }
    return {
      recipientId: r.id,
      name: r.name,
      destination: r.destination,
      fileName: r.fileName,
      subject: render(template.subject, r),
      body: render(template.body, r),
      issues,
      ready: issues.length === 0,
      confirmed: r.confirmed,
    };
  });

  const readyCount = rows.filter((row) => row.ready).length;
  const confirmedCount = rows.filter((row) => row.confirmed).length;
  return {
    rows,
    summary: {
      total: rows.length,
      readyCount,
      reviewCount: rows.length - readyCount,
      confirmedCount,
      preparationComplete: rows.length > 0 && readyCount === rows.length && confirmedCount === rows.length,
    },
    placeholders,
  };
}
