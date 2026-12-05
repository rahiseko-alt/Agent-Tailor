import { z } from 'zod';

export const DateStringSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const TimeStringSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

export const SlotSchema = z.object({
  createdAt: z.string(),
  date: DateStringSchema,
  endTime: TimeStringSchema,
  id: z.string().min(1),
  note: z.string(),
  startTime: TimeStringSchema,
  title: z.string().min(1),
  updatedAt: z.string(),
});
export type Slot = z.infer<typeof SlotSchema>;

export const CreateSlotSchema = z.object({
  date: DateStringSchema,
  endTime: TimeStringSchema,
  note: z.string().max(500).optional().default(''),
  startTime: TimeStringSchema,
  title: z.string().min(1).max(100),
});
export type CreateSlotInput = z.infer<typeof CreateSlotSchema>;

export const UpdateSlotSchema = CreateSlotSchema.partial();
export type UpdateSlotInput = z.infer<typeof UpdateSlotSchema>;

export const BookingStatusSchema = z.enum(['tentative', 'confirmed', 'declined', 'cancelled']);
export type BookingStatus = z.infer<typeof BookingStatusSchema>;

export const BookingStatusLabels: Record<BookingStatus, string> = {
  cancelled: 'キャンセル',
  confirmed: '確定',
  declined: '辞退',
  tentative: '仮押さえ',
};

export const BookingSchema = z.object({
  contact: z.string(),
  counterpartName: z.string().min(1),
  createdAt: z.string(),
  date: DateStringSchema,
  endTime: TimeStringSchema,
  id: z.string().min(1),
  note: z.string(),
  slotId: z.string().nullable(),
  startTime: TimeStringSchema,
  status: BookingStatusSchema,
  title: z.string().min(1),
  updatedAt: z.string(),
});
export type Booking = z.infer<typeof BookingSchema>;

export const CreateBookingSchema = z.object({
  contact: z.string().max(200).optional().default(''),
  counterpartName: z.string().min(1).max(100),
  date: DateStringSchema,
  endTime: TimeStringSchema,
  note: z.string().max(500).optional().default(''),
  slotId: z.string().nullable().optional().default(null),
  startTime: TimeStringSchema,
  status: BookingStatusSchema.optional().default('tentative'),
  title: z.string().min(1).max(100),
});
export type CreateBookingInput = z.infer<typeof CreateBookingSchema>;

export const UpdateBookingSchema = CreateBookingSchema.partial();
export type UpdateBookingInput = z.infer<typeof UpdateBookingSchema>;

export const ChangeStatusSchema = z.object({
  status: BookingStatusSchema,
});
export type ChangeStatusInput = z.infer<typeof ChangeStatusSchema>;

export const SlotAvailabilitySchema = z.enum(['open', 'tentative', 'booked', 'past']);
export type SlotAvailability = z.infer<typeof SlotAvailabilitySchema>;

export const SlotAvailabilityLabels: Record<SlotAvailability, string> = {
  booked: '確定済み',
  open: '空き',
  past: '終了',
  tentative: '仮押さえあり',
};

export const GapTypeSchema = z.enum([
  'DOUBLE_BOOKING',
  'NO_CONTACT',
  'PAST_SLOT',
  'SLOT_OVERLAP',
  'TENTATIVE_TOMORROW',
]);
export type GapType = z.infer<typeof GapTypeSchema>;

export const GapSchema = z.object({
  bookingId: z.string().nullable(),
  message: z.string(),
  slotId: z.string().nullable(),
  type: GapTypeSchema,
});
export type Gap = z.infer<typeof GapSchema>;

export const WeekDaySchema = z.object({
  bookings: z.array(BookingSchema),
  date: DateStringSchema,
  slots: z.array(
    SlotSchema.extend({ availability: SlotAvailabilitySchema }),
  ),
  weekday: z.string(),
});
export type WeekDay = z.infer<typeof WeekDaySchema>;

export const WeekViewSchema = z.object({
  days: z.array(WeekDaySchema),
  weekEnd: DateStringSchema,
  weekStart: DateStringSchema,
});
export type WeekView = z.infer<typeof WeekViewSchema>;

export const GuideRequestSchema = z.object({
  counterpartName: z.string().min(1).max(100),
  slotIds: z.array(z.string().min(1)).min(1),
});
export type GuideRequest = z.infer<typeof GuideRequestSchema>;

export const GuideMessageSchema = z.object({
  email: z.object({ body: z.string(), subject: z.string() }),
  line: z.object({ body: z.string() }),
  needsCheck: z.array(z.string()),
});
export type GuideMessage = z.infer<typeof GuideMessageSchema>;

export const ReminderMessageSchema = z.object({
  email: z.object({ body: z.string(), subject: z.string() }),
  line: z.object({ body: z.string() }),
  needsCheck: z.array(z.string()),
});
export type ReminderMessage = z.infer<typeof ReminderMessageSchema>;
