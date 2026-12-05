// 顧客に合わせて変える所は、このファイル1か所にまとめている。
// 仕分け規則そのものは画面から追加・変更できる。ここに置くのは、
// 新しいファイル名の組み立て方と、最初の見本規則だけ。

import type { FilingRule } from '@document-filer/shared';

// 新しいファイル名の組み立て方。{日付} は YYYY-MM-DD、{取引先} はファイル名
// から読み取った取引先名らしい文字列、{種別} は規則の書類種別。
// 例: "{日付}_{取引先}_{種別}" → "2026-12-03_株式会社アオゾラショウテン_請求書.pdf"
export const NAME_TEMPLATE = '{日付}_{取引先}_{種別}';

// 受け取りフォルダと保存フォルダの名前（どちらも server/data の中）。
export const INBOX_DIR_NAME = 'inbox';
export const FILED_DIR_NAME = 'filed';

// 最初の見本規則（seed）。顧客の書類の種類に合わせて画面から変える前提。
// folderPattern には {年} {年月} {種別} {取引先} が使える。
export const DEFAULT_RULES: FilingRule[] = [
  { id: 'rule-invoice', name: '請求書', keywords: ['請求書'], docType: '請求書', folderPattern: '{年月}/{種別}' },
  { id: 'rule-receipt', name: '領収書', keywords: ['領収書'], docType: '領収書', folderPattern: '{年月}/{種別}' },
  { id: 'rule-quote', name: '見積書', keywords: ['見積書'], docType: '見積書', folderPattern: '{年月}/{種別}' },
  { id: 'rule-contract', name: '契約書', keywords: ['契約書'], docType: '契約書', folderPattern: '{種別}' },
  { id: 'rule-delivery', name: '納品書', keywords: ['納品書'], docType: '納品書', folderPattern: '{年月}/{種別}' },
  { id: 'rule-withholding', name: '源泉徴収票', keywords: ['源泉徴収票'], docType: '源泉徴収票', folderPattern: '{年}/{種別}' },
];
