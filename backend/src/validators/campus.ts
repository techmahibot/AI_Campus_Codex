import { z } from 'zod';

const title = z.string().trim().min(1).max(120);
const date = z.string().datetime({ offset: true });
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const subjectInput = z.object({ name: title, code: z.string().trim().max(24).default(''), color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#65835b') }).strict();
export const timetableInput = z.object({ subjectId: z.string().min(1), weekday: z.number().int().min(0).max(6), startsAt: clock, endsAt: clock, location: z.string().trim().max(120).default(''), effectiveFrom: date, effectiveTo: date.nullable().optional() }).strict().refine(v => v.startsAt < v.endsAt, { message: 'Class end must follow its start.' }).refine(v => !v.effectiveTo || new Date(v.effectiveTo) >= new Date(v.effectiveFrom), { message: 'Class end date must not precede its start date.' });
export const attendanceInput = z.object({ timetableId: z.string().min(1), classDate: date, status: z.enum(['present', 'absent', 'late', 'excused']), note: z.string().trim().max(500).default('') }).strict();
export const eventInput = z.object({ title, startsAt: date, endsAt: date, kind: z.enum(['personal', 'other']).default('personal') }).strict().refine(v => new Date(v.endsAt) > new Date(v.startsAt), { message: 'Event end must follow its start.' });
export const scheduleInput = z.object({ taskIds: z.array(z.string().min(1)).min(1).max(20).optional(), replacementForId: z.string().min(1).optional(), windowStart: date, windowEnd: date, timezone: z.string().trim().min(1).max(80) }).strict().refine(v => new Date(v.windowEnd) > new Date(v.windowStart), { message: 'Scheduling window end must follow its start.' }).refine(v => !!v.replacementForId || !!v.taskIds?.length, { message: 'Choose tasks to schedule.' });
