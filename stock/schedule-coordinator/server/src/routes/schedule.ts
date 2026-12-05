import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import {
  ChangeStatusSchema,
  CreateBookingSchema,
  CreateSlotSchema,
  GuideRequestSchema,
  UpdateBookingSchema,
  UpdateSlotSchema,
} from '@schedule-tailor/shared';
import type { Booking, Slot } from '@schedule-tailor/shared';
import { loadStore, saveStore, sortBookings, sortSlots } from '../lib/store.js';
import { validateRequest } from '../middleware/validate-request.js';
import { findConfirmedConflicts } from '../services/intelligence/analyze.js';
import { formatCalendarCsv } from '../services/intelligence/format.js';
import { detectGaps } from '../services/intelligence/gaps.js';
import { runPipeline } from '../services/intelligence/pipeline.js';
import { synthesizeGuide, synthesizeReminder } from '../services/intelligence/synthesize.js';
import { addDays, rangesOverlap, todayString } from '../services/intelligence/time-utils.js';

export const scheduleRouter = Router();

function slotWarnings(slot: Slot, slots: Slot[]): string[] {
  return slots
    .filter((s) => s.id !== slot.id && s.date === slot.date && rangesOverlap(slot, s))
    .map((s) => `枠が重なっています: ${s.startTime}〜${s.endTime}「${s.title}」`);
}

scheduleRouter.get('/slots', async (_req, res, next) => {
  try {
    const store = await loadStore();
    res.json({ data: sortSlots(store.slots) });
  } catch (err) { next(err); }
});

scheduleRouter.post('/slots', validateRequest(CreateSlotSchema), async (req, res, next) => {
  try {
    if (req.body.endTime <= req.body.startTime) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: '終了時刻は開始時刻より後にしてください' } });
      return;
    }
    const store = await loadStore();
    const now = new Date().toISOString();
    const slot: Slot = { ...req.body, createdAt: now, id: randomUUID(), updatedAt: now };
    const warnings = slotWarnings(slot, store.slots);
    store.slots.push(slot);
    await saveStore(store);
    res.status(201).json({ data: { slot, warnings } });
  } catch (err) { next(err); }
});

scheduleRouter.put('/slots/:id', validateRequest(UpdateSlotSchema), async (req, res, next) => {
  try {
    const store = await loadStore();
    const index = store.slots.findIndex((s) => s.id === req.params.id);
    if (index < 0) { res.status(404).json({ error: { code: 'NOT_FOUND', message: '枠が見つかりませんでした' } }); return; }
    const merged = { ...(store.slots[index] as Slot), ...req.body, updatedAt: new Date().toISOString() };
    if (merged.endTime <= merged.startTime) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: '終了時刻は開始時刻より後にしてください' } });
      return;
    }
    store.slots[index] = merged;
    await saveStore(store);
    res.json({ data: { slot: merged, warnings: slotWarnings(merged, store.slots) } });
  } catch (err) { next(err); }
});

scheduleRouter.delete('/slots/:id', async (req, res, next) => {
  try {
    const store = await loadStore();
    if (!store.slots.some((s) => s.id === req.params.id)) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: '枠が見つかりませんでした' } });
      return;
    }
    store.slots = store.slots.filter((s) => s.id !== req.params.id);
    await saveStore(store);
    res.json({ data: { deleted: true, id: req.params.id } });
  } catch (err) { next(err); }
});

scheduleRouter.get('/bookings', async (_req, res, next) => {
  try {
    const store = await loadStore();
    res.json({ data: sortBookings(store.bookings) });
  } catch (err) { next(err); }
});

scheduleRouter.post('/bookings', validateRequest(CreateBookingSchema), async (req, res, next) => {
  try {
    if (req.body.endTime <= req.body.startTime) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: '終了時刻は開始時刻より後にしてください' } });
      return;
    }
    const store = await loadStore();
    // 枠が選ばれていたら、日時は枠に合わせる。
    let draft = { ...req.body } as CreateBookingInputShape;
    if (draft.slotId) {
      const slot = store.slots.find((s) => s.id === draft.slotId);
      if (!slot) { res.status(404).json({ error: { code: 'NOT_FOUND', message: '選んだ枠が見つかりませんでした' } }); return; }
      draft = { ...draft, date: slot.date, endTime: slot.endTime, startTime: slot.startTime };
    }
    if (draft.status === 'confirmed') {
      const conflicts = findConfirmedConflicts(draft, store.bookings);
      if (conflicts.length > 0) {
        res.status(409).json({
          error: {
            code: 'CONFLICT',
            message: `すでに確定した予定と重なっています: ${conflicts.map((c) => `「${c.title}」（${c.counterpartName}）`).join('、')}`,
          },
        });
        return;
      }
    }
    const now = new Date().toISOString();
    const booking: Booking = { ...draft, createdAt: now, id: randomUUID(), updatedAt: now };
    store.bookings.push(booking);
    await saveStore(store);
    res.status(201).json({ data: booking });
  } catch (err) { next(err); }
});

type CreateBookingInputShape = {
  contact: string;
  counterpartName: string;
  date: string;
  endTime: string;
  note: string;
  slotId: string | null;
  startTime: string;
  status: Booking['status'];
  title: string;
};

scheduleRouter.put('/bookings/:id', validateRequest(UpdateBookingSchema), async (req, res, next) => {
  try {
    const store = await loadStore();
    const index = store.bookings.findIndex((b) => b.id === req.params.id);
    if (index < 0) { res.status(404).json({ error: { code: 'NOT_FOUND', message: '予定が見つかりませんでした' } }); return; }
    const merged = { ...(store.bookings[index] as Booking), ...req.body, updatedAt: new Date().toISOString() };
    if (merged.endTime <= merged.startTime) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: '終了時刻は開始時刻より後にしてください' } });
      return;
    }
    // 更新でも、新規登録・確定時と同じ重複チェックを行う（確定済み同士の重なりを作らない）。
    if (merged.status === 'confirmed') {
      const conflicts = findConfirmedConflicts(merged, store.bookings);
      if (conflicts.length > 0) {
        res.status(409).json({
          error: {
            code: 'CONFLICT',
            message: `すでに確定した予定と重なっています: ${conflicts.map((c) => `「${c.title}」（${c.counterpartName}）`).join('、')}`,
          },
        });
        return;
      }
    }
    store.bookings[index] = merged;
    await saveStore(store);
    res.json({ data: merged });
  } catch (err) { next(err); }
});

scheduleRouter.post('/bookings/:id/status', validateRequest(ChangeStatusSchema), async (req, res, next) => {
  try {
    const store = await loadStore();
    const index = store.bookings.findIndex((b) => b.id === req.params.id);
    if (index < 0) { res.status(404).json({ error: { code: 'NOT_FOUND', message: '予定が見つかりませんでした' } }); return; }
    const current = store.bookings[index] as Booking;
    if (req.body.status === 'confirmed') {
      const conflicts = findConfirmedConflicts(current, store.bookings);
      if (conflicts.length > 0) {
        res.status(409).json({
          error: {
            code: 'CONFLICT',
            message: `すでに確定した予定と重なっているため、確定できません: ${conflicts.map((c) => `「${c.title}」（${c.counterpartName}）`).join('、')}`,
          },
        });
        return;
      }
    }
    const updated = { ...current, status: req.body.status as Booking['status'], updatedAt: new Date().toISOString() };
    store.bookings[index] = updated;
    await saveStore(store);
    res.json({ data: updated });
  } catch (err) { next(err); }
});

scheduleRouter.delete('/bookings/:id', async (req, res, next) => {
  try {
    const store = await loadStore();
    if (!store.bookings.some((b) => b.id === req.params.id)) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: '予定が見つかりませんでした' } });
      return;
    }
    store.bookings = store.bookings.filter((b) => b.id !== req.params.id);
    await saveStore(store);
    res.json({ data: { deleted: true, id: req.params.id } });
  } catch (err) { next(err); }
});

scheduleRouter.get('/week', async (req, res, next) => {
  try {
    const store = await loadStore();
    const today = todayString();
    const base = typeof req.query.start === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.start)
      ? req.query.start
      : today;
    const result = runPipeline(store.settings, store.slots, store.bookings, today, base);
    res.json({ data: result });
  } catch (err) { next(err); }
});

scheduleRouter.get('/gaps', async (_req, res, next) => {
  try {
    const store = await loadStore();
    const today = todayString();
    res.json({ data: detectGaps(store.slots, store.bookings, today, addDays(today, 1)) });
  } catch (err) { next(err); }
});

scheduleRouter.post('/messages/guide', validateRequest(GuideRequestSchema), async (req, res, next) => {
  try {
    const store = await loadStore();
    const slots = store.slots.filter((s) => (req.body.slotIds as string[]).includes(s.id));
    res.json({ data: synthesizeGuide(store.settings, req.body.counterpartName, slots) });
  } catch (err) { next(err); }
});

scheduleRouter.get('/messages/reminder/:bookingId', async (req, res, next) => {
  try {
    const store = await loadStore();
    const booking = store.bookings.find((b) => b.id === req.params.bookingId);
    if (!booking) { res.status(404).json({ error: { code: 'NOT_FOUND', message: '予定が見つかりませんでした' } }); return; }
    res.json({ data: synthesizeReminder(store.settings, booking) });
  } catch (err) { next(err); }
});

scheduleRouter.get('/export/csv', async (_req, res, next) => {
  try {
    const store = await loadStore();
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="schedule.csv"');
    res.send(`\uFEFF${formatCalendarCsv(store.bookings)}`);
  } catch (err) { next(err); }
});
