import type { Request, Response } from 'express';
import { db } from '../../config/db.ts';
import { HttpError } from '../../middleware/errors.ts';
import { attendanceInput, eventInput, scheduleInput, subjectInput, timetableInput } from '../../validators/campus.ts';
import { z } from 'zod';
import { deleteGoogleEventForUser } from './google.controller.ts';
import { attendanceEligibility } from '../../algorithms/attendance.ts';

const uid = (req: Request) => req.userId!;
const onboardingInput = z.object({ timezone: z.string().trim().min(1).max(80), subjects: z.array(z.string().trim().min(1).max(120)).max(12) }).strict().refine(v => new Set(v.subjects.map(s => s.toLowerCase())).size === v.subjects.length, { message: 'Subject names must be unique.' });
const minutes = (value: string) => { const [h, m] = value.split(':').map(Number); return h * 60 + m; };
const dateParts = (date: Date, timezone: string) => Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(date).map(p => [p.type, p.value]));
function localToUtc(day: string, clock: string, timezone: string) {
  const [year, month, date] = day.split('-').map(Number), [hour, minute] = clock.split(':').map(Number);
  const target = Date.UTC(year, month - 1, date, hour, minute);
  let guess = target;
  for (let i = 0; i < 3; i++) {
    const parts = dateParts(new Date(guess), timezone);
    const rendered = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute));
    const desired = Date.UTC(year, month - 1, date, hour, minute);
    guess += desired - rendered;
  }
  return new Date(guess);
}
function overlaps(a: { startsAt: Date; endsAt: Date }, b: { startsAt: Date; endsAt: Date }) { return a.startsAt < b.endsAt && b.startsAt < a.endsAt; }

export async function listSubjects(req: Request, res: Response) { res.json(await db.subject.findMany({ where: { userId: uid(req) }, orderBy: { name: 'asc' } })); }
export async function createSubject(req: Request, res: Response) { res.status(201).json(await db.subject.create({ data: { ...subjectInput.parse(req.body), userId: uid(req) } })); }
export async function updateSubject(req: Request, res: Response) {
  const result = await db.subject.updateMany({ where: { id: String(req.params.id), userId: uid(req) }, data: subjectInput.partial().strict().parse(req.body) });
  if (!result.count) throw new HttpError(404, 'Subject not found.'); res.json({ updated: true });
}
export async function deleteSubject(req: Request, res: Response) {
  const result = await db.subject.deleteMany({ where: { id: String(req.params.id), userId: uid(req) } });
  if (!result.count) throw new HttpError(404, 'Subject not found.'); res.status(204).end();
}
export async function listTimetable(req: Request, res: Response) { res.json(await db.timetable.findMany({ where: { userId: uid(req) }, include: { subject: true }, orderBy: [{ weekday: 'asc' }, { startsAt: 'asc' }] })); }
export async function createTimetable(req: Request, res: Response) {
  const input = timetableInput.parse(req.body);
  if (!await db.subject.findFirst({ where: { id: input.subjectId, userId: uid(req) } })) throw new HttpError(404, 'Subject not found.');
  const conflict = await db.timetable.findFirst({ where: { userId: uid(req), weekday: input.weekday, startsAt: { lt: input.endsAt }, endsAt: { gt: input.startsAt }, AND: [{ OR: [{ effectiveTo: null }, { effectiveTo: { gte: new Date(input.effectiveFrom) } }] }, ...(input.effectiveTo ? [{ effectiveFrom: { lte: new Date(input.effectiveTo) } }] : [])] } });
  if (conflict) throw new HttpError(409, 'This class overlaps another timetable entry.');
  res.status(201).json(await db.timetable.create({ data: { ...input, effectiveFrom: new Date(input.effectiveFrom), effectiveTo: input.effectiveTo ? new Date(input.effectiveTo) : null, userId: uid(req) }, include: { subject: true } }));
}
export async function deleteTimetable(req: Request, res: Response) {
  const result = await db.timetable.deleteMany({ where: { id: String(req.params.id), userId: uid(req) } });
  if (!result.count) throw new HttpError(404, 'Timetable entry not found.'); res.status(204).end();
}
export async function listAttendance(req: Request, res: Response) {
  res.json(await db.attendance.findMany({ where: { userId: uid(req) }, include: { timetable: { include: { subject: true } } }, orderBy: { classDate: 'desc' }, take: 500 }));
}
export async function recordAttendance(req: Request, res: Response) {
  const input = attendanceInput.parse(req.body);
  const classDate = new Date(input.classDate);
  const course = await db.timetable.findFirst({ where: { id: input.timetableId, userId: uid(req) }, include: { user: { select: { timezone: true } } } });
  if (!course) throw new HttpError(404, 'Timetable class not found.');
  const local = dateParts(classDate, course.user.timezone), weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(local.weekday);
  const localDay = localToUtc(`${local.year}-${local.month}-${local.day}`, '12:00', course.user.timezone);
  if (course.weekday !== weekday || course.effectiveFrom > localDay || (course.effectiveTo && course.effectiveTo < localDay)) throw new HttpError(400, 'That date does not match this class timetable entry.');
  const record = await db.attendance.upsert({ where: { timetableId_classDate: { timetableId: input.timetableId, classDate } }, create: { ...input, classDate, userId: uid(req) }, update: { status: input.status, note: input.note } });
  res.status(201).json(record);
}
export async function listEvents(req: Request, res: Response) {
  const start = req.query.start ? new Date(String(req.query.start)) : new Date(Date.now() - 30 * 86400000);
  const end = req.query.end ? new Date(String(req.query.end)) : new Date(Date.now() + 60 * 86400000);
  res.json(await db.calendarEvent.findMany({ where: { userId: uid(req), startsAt: { lt: end }, endsAt: { gt: start } }, orderBy: { startsAt: 'asc' } }));
}
export async function createEvent(req: Request, res: Response) {
  const input = eventInput.parse(req.body), startsAt = new Date(input.startsAt), endsAt = new Date(input.endsAt);
  const [conflict, scheduled, user, timetable] = await Promise.all([
    db.calendarEvent.findFirst({ where: { userId: uid(req), startsAt: { lt: endsAt }, endsAt: { gt: startsAt } } }),
    db.studySession.findFirst({ where: { plan: { userId: uid(req), status: 'confirmed' }, startsAt: { lt: endsAt }, endsAt: { gt: startsAt } } }),
    db.user.findUniqueOrThrow({ where: { id: uid(req) }, select: { timezone: true } }),
    db.timetable.findMany({ where: { userId: uid(req) } }),
  ]);
  if (conflict || scheduled) throw new HttpError(409, 'This event overlaps another calendar item.');
  const dayKeys = new Set<string>();
  for (let cursor = startsAt; cursor < endsAt; cursor = new Date(cursor.getTime() + 6 * 3600000)) { const p = dateParts(cursor, user.timezone); dayKeys.add(`${p.year}-${p.month}-${p.day}`); }
  for (const day of dayKeys) {
    const p = dateParts(localToUtc(day, '12:00', user.timezone), user.timezone), weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday);
    for (const c of timetable.filter(c => c.weekday === weekday && c.effectiveFrom <= localToUtc(day, '23:59', user.timezone) && (!c.effectiveTo || c.effectiveTo >= localToUtc(day, '00:00', user.timezone)))) {
      if (overlaps({ startsAt, endsAt }, { startsAt: localToUtc(day, c.startsAt, user.timezone), endsAt: localToUtc(day, c.endsAt, user.timezone) })) throw new HttpError(409, 'This event overlaps a class in your timetable.');
    }
  }
  res.status(201).json(await db.calendarEvent.create({ data: { ...input, startsAt, endsAt, userId: uid(req) } }));
}
export async function deleteEvent(req: Request, res: Response) {
  const event = await db.calendarEvent.findFirst({ where: { id: String(req.params.id), userId: uid(req) } });
  if (!event) throw new HttpError(404, 'Calendar event not found.');
  if (event.externalId) await deleteGoogleEventForUser(uid(req), event.externalId);
  const result = await db.calendarEvent.deleteMany({ where: { id: event.id, userId: uid(req) } });
  if (!result.count) throw new HttpError(404, 'Calendar event not found.'); res.status(204).end();
}

export async function proposeSchedule(req: Request, res: Response) {
  const input = scheduleInput.parse(req.body), start = new Date(input.windowStart), end = new Date(input.windowEnd);
  try { new Intl.DateTimeFormat('en', { timeZone: input.timezone }).format(new Date()); } catch { throw new HttpError(400, 'Choose a valid IANA timezone.'); }
  if (end.getTime() - start.getTime() > 31 * 86400000) throw new HttpError(400, 'Choose a scheduling window of 31 days or less.');
  const preferences = await db.user.findUniqueOrThrow({ where: { id: uid(req) } });
  const replacedPlan = input.replacementForId ? await db.studyPlan.findFirst({ where: { id: input.replacementForId, userId: uid(req), status: 'confirmed' }, include: { sessions: true } }) : null;
  if (input.replacementForId && !replacedPlan) throw new HttpError(404, 'Confirmed study plan not found.');
  const taskIds = replacedPlan ? [...new Set(replacedPlan.sessions.flatMap(s => s.taskId ? [s.taskId] : []))] : input.taskIds ?? [];
  if (!taskIds.length) throw new HttpError(400, 'This study plan has no tasks to reschedule.');
  const tasks = await db.task.findMany({ where: { userId: uid(req), id: { in: taskIds }, completed: false }, orderBy: { dueAt: 'asc' } });
  if (tasks.length !== taskIds.length) throw new HttpError(409, 'One or more tasks in this plan are no longer available.');
  const [events, classes, sessions] = await Promise.all([
    db.calendarEvent.findMany({ where: { userId: uid(req), startsAt: { lt: end }, endsAt: { gt: start } } }),
    db.timetable.findMany({ where: { userId: uid(req), effectiveFrom: { lt: end }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: start } }] }, include: { subject: true } }),
    db.studySession.findMany({ where: { plan: { userId: uid(req), status: 'confirmed', ...(replacedPlan ? { id: { not: replacedPlan.id } } : {}) }, startsAt: { lt: new Date(end.getTime() + 86400000) }, endsAt: { gt: new Date(start.getTime() - 86400000) } } }),
  ]);
  const busy: { startsAt: Date; endsAt: Date }[] = [...events, ...sessions];
  const dayKeys = new Set<string>();
  for (let cursor = new Date(start); cursor < end; cursor = new Date(cursor.getTime() + 6 * 3600000)) { const p = dateParts(cursor, input.timezone); dayKeys.add(`${p.year}-${p.month}-${p.day}`); }
  const lastDay = dateParts(new Date(end.getTime() - 1), input.timezone);
  dayKeys.add(`${lastDay.year}-${lastDay.month}-${lastDay.day}`);
  for (const day of dayKeys) {
    const noon = localToUtc(day, '12:00', input.timezone), weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(dateParts(noon, input.timezone).weekday);
    for (const c of classes.filter(c => c.weekday === weekday && c.effectiveFrom <= localToUtc(day, '23:59', input.timezone) && (!c.effectiveTo || c.effectiveTo >= localToUtc(day, '00:00', input.timezone)))) {
      const s = localToUtc(day, c.startsAt, input.timezone), e = localToUtc(day, c.endsAt, input.timezone);
      if (e > start && s < end) busy.push({ startsAt: s, endsAt: e });
    }
  }
  busy.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  const sessionsProposed: { taskId: string; title: string; startsAt: Date; endsAt: Date }[] = [];
  const dailyUsed = new Map<string, number>();
  for (const session of sessions) {
    const p = dateParts(session.startsAt, input.timezone), day = `${p.year}-${p.month}-${p.day}`;
    dailyUsed.set(day, (dailyUsed.get(day) ?? 0) + (session.endsAt.getTime() - session.startsAt.getTime()) / 60000);
  }
  for (const task of tasks) {
    let remaining = task.minutes;
    for (const day of dayKeys) {
      const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(dateParts(localToUtc(day, '12:00', input.timezone), input.timezone).weekday);
      if (!preferences.studyDays.includes(weekday)) continue;
      for (let slot = minutes(preferences.studyStart); slot < minutes(preferences.studyEnd) && remaining > 0; slot += 15) {
        const leftToday = preferences.dailyStudyMinutes - (dailyUsed.get(day) ?? 0);
        if (leftToday < 15) break;
        const chunk = Math.min(preferences.sessionMinutes, remaining, leftToday, minutes(preferences.studyEnd) - slot), clock = `${String(Math.floor(slot / 60)).padStart(2, '0')}:${String(slot % 60).padStart(2, '0')}`;
        if (chunk < 15) continue;
        const s = localToUtc(day, clock, input.timezone), e = new Date(s.getTime() + chunk * 60000);
        if (s < start || e > end || s < new Date() || e > task.dueAt || e > localToUtc(day, preferences.studyEnd, input.timezone)) continue;
        if (busy.some(b => overlaps({ startsAt: s, endsAt: e }, b))) continue;
        sessionsProposed.push({ taskId: task.id, title: task.title, startsAt: s, endsAt: e }); busy.push({ startsAt: s, endsAt: e }); remaining -= chunk;
        dailyUsed.set(day, (dailyUsed.get(day) ?? 0) + chunk);
        slot += Math.ceil(chunk / 15) * 15 - 15;
      }
      if (!remaining) break;
    }
    if (remaining) {
      const discarded = sessionsProposed.filter(s => s.taskId === task.id);
      for (const s of discarded) { const p = dateParts(s.startsAt, input.timezone), day = `${p.year}-${p.month}-${p.day}`; dailyUsed.set(day, (dailyUsed.get(day) ?? 0) - (s.endsAt.getTime() - s.startsAt.getTime()) / 60000); const i = busy.findIndex(b => b.startsAt.getTime() === s.startsAt.getTime() && b.endsAt.getTime() === s.endsAt.getTime()); if (i >= 0) busy.splice(i, 1); }
      for (let i = sessionsProposed.length - 1; i >= 0; i--) if (sessionsProposed[i].taskId === task.id) sessionsProposed.splice(i, 1);
    }
  }
  const plan = await db.studyPlan.create({ data: { userId: uid(req), title: replacedPlan ? 'Proposed reschedule' : 'Proposed study schedule', timezone: input.timezone, replacementForId: replacedPlan?.id, sessions: { create: sessionsProposed.map(s => ({ taskId: s.taskId, title: s.title, startsAt: s.startsAt, endsAt: s.endsAt })) } }, include: { sessions: true } });
  res.status(201).json({ id: plan.id, timezone: plan.timezone, sessions: plan.sessions, unscheduledTaskIds: tasks.filter(t => !sessionsProposed.some(s => s.taskId === t.id)).map(t => t.id), notice: 'Review the proposed times before confirming. No external calendar was changed.' });
}
export async function confirmSchedule(req: Request, res: Response) {
  const id = String(req.params.id);
  const confirmed = await db.$transaction(async tx => {
    const plan = await tx.studyPlan.findFirst({ where: { id, userId: uid(req), status: 'proposed' }, include: { sessions: true } });
    if (!plan) throw new HttpError(404, 'Schedule proposal not found.');
    if (!plan.sessions.length) throw new HttpError(400, 'This proposal has no sessions to confirm.');
    const taskIds = [...new Set(plan.sessions.flatMap(s => s.taskId ? [s.taskId] : []))];
    const [events, classes, otherSessions] = await Promise.all([
      tx.calendarEvent.findMany({ where: { userId: uid(req), startsAt: { lt: new Date(Math.max(...plan.sessions.map(s => s.endsAt.getTime()))) }, endsAt: { gt: new Date(Math.min(...plan.sessions.map(s => s.startsAt.getTime()))) } } }),
      tx.timetable.findMany({ where: { userId: uid(req) }, orderBy: { weekday: 'asc' } }),
      tx.studySession.findMany({ where: { plan: { userId: uid(req), status: 'confirmed', ...(plan.replacementForId ? { id: { not: plan.replacementForId } } : {}) } } }),
    ]);
    for (let i = 0; i < plan.sessions.length; i++) for (let j = i + 1; j < plan.sessions.length; j++) if (overlaps(plan.sessions[i], plan.sessions[j])) throw new HttpError(409, 'Proposed study sessions overlap.');
    if (plan.sessions.some(s => events.some(e => overlaps(s, e)) || otherSessions.some(e => overlaps(s, e)))) throw new HttpError(409, 'Your calendar changed and this proposal now conflicts. Please make a new proposal.');
    const preferences = await tx.user.findUniqueOrThrow({ where: { id: uid(req) } });
    const dailyUsed = new Map<string, number>();
    for (const s of [...otherSessions, ...plan.sessions]) {
      const p = dateParts(s.startsAt, plan.timezone), day = `${p.year}-${p.month}-${p.day}`;
      dailyUsed.set(day, (dailyUsed.get(day) ?? 0) + (s.endsAt.getTime() - s.startsAt.getTime()) / 60000);
    }
    const tasks = taskIds.length ? await tx.task.findMany({ where: { id: { in: taskIds }, userId: uid(req), completed: false } }) : [];
    if (tasks.length !== taskIds.length || plan.sessions.some(s => s.taskId && s.endsAt > tasks.find(t => t.id === s.taskId)!.dueAt)) throw new HttpError(409, 'A task in this proposal is no longer available before its deadline. Please make a new proposal.');
    for (const s of plan.sessions) {
      const p = dateParts(s.startsAt, plan.timezone), weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday), startClock = new Intl.DateTimeFormat('en-GB', { timeZone: plan.timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(s.startsAt), endClock = new Intl.DateTimeFormat('en-GB', { timeZone: plan.timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(s.endsAt), localDayStart = localToUtc(`${p.year}-${p.month}-${p.day}`, '00:00', plan.timezone), localDayEnd = localToUtc(`${p.year}-${p.month}-${p.day}`, '23:59', plan.timezone);
      const day = `${p.year}-${p.month}-${p.day}`;
      if (s.startsAt < new Date() || !preferences.studyDays.includes(weekday) || startClock < preferences.studyStart || endClock > preferences.studyEnd || (s.endsAt.getTime() - s.startsAt.getTime()) / 60000 > preferences.sessionMinutes || (dailyUsed.get(day) ?? 0) > preferences.dailyStudyMinutes) throw new HttpError(409, 'Your study preferences or available time changed. Please make a new proposal.');
      if (classes.some(c => c.weekday === weekday && c.effectiveFrom <= localDayEnd && (!c.effectiveTo || c.effectiveTo >= localDayStart) && minutes(c.startsAt) < minutes(endClock) && minutes(c.endsAt) > minutes(startClock))) throw new HttpError(409, 'Your timetable changed and this proposal now conflicts. Please make a new proposal.');
    }
    if (plan.replacementForId) {
      const replaced = await tx.studyPlan.updateMany({ where: { id: plan.replacementForId, userId: uid(req), status: 'confirmed' }, data: { status: 'rescheduled' } });
      if (!replaced.count) throw new HttpError(409, 'This study plan has already been rescheduled. Review a new proposal.');
    }
    return tx.studyPlan.update({ where: { id: plan.id }, data: { status: 'confirmed' }, include: { sessions: true } });
  }, { isolationLevel: 'Serializable' });
  res.json(confirmed);
}
export async function listPlans(req: Request, res: Response) { res.json(await db.studyPlan.findMany({ where: { userId: uid(req) }, include: { sessions: true }, orderBy: { createdAt: 'desc' } })); }
export async function discardPlan(req: Request, res: Response) { const result = await db.studyPlan.deleteMany({ where: { id: String(req.params.id), userId: uid(req), status: 'proposed' } }); if (!result.count) throw new HttpError(404, 'Open schedule proposal not found.'); res.status(204).end(); }
export async function analytics(req: Request, res: Response) {
  const target = z.coerce.number().int().min(1).max(100).default(75).parse(req.query.attendanceTarget ?? 75);
  const [subjects, attendance, assignments, exams, tasks, sessions] = await Promise.all([
    db.subject.findMany({ where: { userId: uid(req) }, include: { timetable: { include: { attendance: true } } } }),
    db.attendance.findMany({ where: { userId: uid(req) } }),
    db.assignment.findMany({ where: { userId: uid(req) } }), db.exam.count({ where: { userId: uid(req) } }),
    db.task.findMany({ where: { userId: uid(req) } }), db.studySession.findMany({ where: { plan: { userId: uid(req), status: 'confirmed' } } }),
  ]);
  const perSubject = subjects.map(subject => { const records = subject.timetable.flatMap(t => t.attendance), eligible = records.filter(a => a.status !== 'excused'), present = eligible.filter(a => a.status === 'present' || a.status === 'late').length; return { id: subject.id, name: subject.name, sessions: records.length, ...attendanceEligibility(present, eligible.length, target) }; });
  const eligible = attendance.filter(a => a.status !== 'excused');
  res.json({ attendance: { total: eligible.length, present: eligible.filter(a => a.status === 'present' || a.status === 'late').length }, attendanceTarget: target, perSubject, assignments: { total: assignments.length, completed: assignments.filter(a => a.completed).length, overdue: assignments.filter(a => !a.completed && a.dueAt < new Date()).length }, exams, study: { completedTasks: tasks.filter(t => t.completed).length, scheduledSessions: sessions.length, minutesScheduled: sessions.reduce((sum, s) => sum + (s.endsAt.getTime() - s.startsAt.getTime()) / 60000, 0) } });
}
export async function listNotifications(req: Request, res: Response) { res.json(await db.notification.findMany({ where: { userId: uid(req) }, orderBy: [{ readAt: 'asc' }, { scheduledFor: 'desc' }], take: 100 })); }
export async function markNotificationRead(req: Request, res: Response) { const changed = await db.notification.updateMany({ where: { id: String(req.params.id), userId: uid(req) }, data: { readAt: new Date() } }); if (!changed.count) throw new HttpError(404, 'Notification not found.'); res.json({ updated: true }); }
export async function completeOnboarding(req: Request, res: Response) {
  const input = onboardingInput.parse(req.body);
  try { new Intl.DateTimeFormat('en', { timeZone: input.timezone }).format(new Date()); } catch { throw new HttpError(400, 'Choose a valid IANA timezone.'); }
  const colors = ['#65835b', '#7b78a8', '#bd8c5e', '#578b8a', '#a56e79', '#8a9955'];
  await db.$transaction(async tx => {
    await tx.user.update({ where: { id: uid(req) }, data: { timezone: input.timezone, onboardingCompleted: true } });
    for (const [index, name] of input.subjects.entries()) await tx.subject.upsert({ where: { userId_name: { userId: uid(req), name } }, create: { userId: uid(req), name, color: colors[index % colors.length] }, update: {} });
  });
  res.json(await db.user.findUniqueOrThrow({ where: { id: uid(req) }, select: { id: true, name: true, email: true, timezone: true, onboardingCompleted: true } }));
}
