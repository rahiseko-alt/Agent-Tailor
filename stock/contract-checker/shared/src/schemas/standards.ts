import { z } from 'zod';

/**
 * 自分の標準条件一式。顧客に合わせて変える所は、ここ（設定の1か所）だけにまとめる。
 * 画面の「標準条件」欄から編集し、保存先は store.json の standards。
 */
export const StandardTermsSchema = z.object({
  /** 署名や文面に出す自分の名前・屋号 */
  businessName: z.string().min(1),
  /** 支払いは納品・検収後、この日数以内が標準 */
  paymentDueDays: z.number().int().min(1).max(365),
  /** 無償の修正はこの回数までが標準 */
  maxRevisions: z.number().int().min(0).max(99),
  /** 著作権の譲渡を受け入れるか（false = 譲渡しないのが標準） */
  allowRightsTransfer: z.boolean(),
  /** 秘密保持の取り決めが必須か */
  ndaRequired: z.boolean(),
  /** 着手後の解約では進捗分の支払いが必要か */
  cancellationRequiresProgressPayment: z.boolean(),
});

export type StandardTerms = z.infer<typeof StandardTermsSchema>;

export const DEFAULT_STANDARD_TERMS: StandardTerms = {
  businessName: 'サンプル個人事業主',
  paymentDueDays: 30,
  maxRevisions: 2,
  allowRightsTransfer: false,
  ndaRequired: true,
  cancellationRequiresProgressPayment: true,
};
