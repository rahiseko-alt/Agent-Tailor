import { z } from 'zod';
import { TimeStringSchema } from './schedule.js';

// 顧客に合わせて変える所は、この設定に集約する（保存先は server/data/store.json の settings）。
export const SettingsSchema = z.object({
  businessEndTime: TimeStringSchema,
  businessName: z.string().min(1),
  businessStartTime: TimeStringSchema,
  defaultSlotMinutes: z.number().int().min(15).max(480),
  ownerName: z.string().min(1),
  signature: z.string(),
  updatedAt: z.string(),
});
export type Settings = z.infer<typeof SettingsSchema>;

export const UpdateSettingsSchema = SettingsSchema.omit({ updatedAt: true }).partial();
export type UpdateSettingsInput = z.infer<typeof UpdateSettingsSchema>;

export const DefaultSettings: Omit<Settings, 'updatedAt'> = {
  businessEndTime: '18:00',
  businessName: 'サンプル相談室',
  businessStartTime: '09:00',
  defaultSlotMinutes: 60,
  ownerName: 'サンプル 太郎',
  signature: 'サンプル相談室 サンプル 太郎',
};
