import { z } from 'zod';

// 仕分け規則1件分。ファイル名にキーワードが含まれていたら、この規則で
// 書類の種別と仕分け先フォルダを決める。規則は上から順に試し、最初に
// 当たった規則を使う。
export const FilingRuleSchema = z.object({
  id: z.string(),
  name: z.string().min(1).max(100),
  // ファイル名に含まれていたらこの規則に当たったとみなす言葉（書類種別など）。
  keywords: z.array(z.string().min(1).max(50)).min(1).max(20),
  // 新しいファイル名と仕分け先に使う書類種別の表示名（例: 請求書）。
  docType: z.string().min(1).max(50),
  // 仕分け先フォルダのパターン。{年} {年月} {種別} {取引先} が使える。
  // 例: "{年月}/{種別}" → "2026-12/請求書"
  folderPattern: z.string().min(1).max(200),
});
export type FilingRule = z.infer<typeof FilingRuleSchema>;

export const CreateFilingRuleSchema = FilingRuleSchema.omit({ id: true });
export type CreateFilingRuleInput = z.infer<typeof CreateFilingRuleSchema>;

export const UpdateFilingRuleSchema = FilingRuleSchema.omit({ id: true });
export type UpdateFilingRuleInput = z.infer<typeof UpdateFilingRuleSchema>;

// 台帳1行分。実行した移動を記録する（元の名前・新しい名前・仕分け先・日時）。
export const LedgerEntrySchema = z.object({
  id: z.string(),
  originalName: z.string().min(1).max(300),
  newName: z.string().min(1).max(300),
  // 仕分け先（保存フォルダからの相対パス。例: "2026-12/請求書/2026-12-03_….pdf"）
  destination: z.string().min(1).max(500),
  executedAt: z.string().min(1),
});
export type LedgerEntry = z.infer<typeof LedgerEntrySchema>;

// 仕分けの実行前に出すプレビュー1行分。ready はそのまま実行でき、
// review は「要確認」で、実行されずに受け取りフォルダへ残る。
export interface PlanItem {
  fileName: string;
  status: 'ready' | 'review';
  newName?: string;
  // 仕分け先フォルダ（保存フォルダからの相対パス）
  destinationFolder?: string;
  reason?: string;
}

export interface ExecuteRequest {
  files: string[];
}

export const ExecuteRequestSchema = z.object({
  files: z.array(z.string().min(1).max(300)).min(1).max(500),
});

export interface ExecuteResultItem {
  fileName: string;
  moved: boolean;
  newName?: string;
  destination?: string;
  reason?: string;
}

export interface ExecuteResult {
  results: ExecuteResultItem[];
  movedCount: number;
  skippedCount: number;
}
