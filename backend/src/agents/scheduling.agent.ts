import { db } from '../config/db.ts';

const clockMinutes = (clock: string) => { const [h, m] = clock.split(':').map(Number); return h * 60 + m; };
const intersects = (a: { startsAt: Date; endsAt: Date }, b: { startsAt: Date; endsAt: Date }) => a.startsAt < b.endsAt && b.startsAt < a.endsAt;

export async function inspectSchedule(userId: string) {
  const now = new Date(), horizon = new Date(now.getTime() + 14 * 86400000);
  const [user, classes, events, sessions] = await Promise.all([
    db.user.findUniqueOrThrow({ where: { id: userId }, select: { timezone: true } }),
    db.timetable.findMany({ where: { userId, effectiveFrom: { lt: horizon }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }] }, include: { subject: true }, orderBy: [{ weekday: 'asc' }, { startsAt: 'asc' }] }),
    db.calendarEvent.findMany({ where: { userId, startsAt: { lt: horizon }, endsAt: { gt: now } }, orderBy: { startsAt: 'asc' } }),
    db.studySession.findMany({ where: { plan: { userId, status: 'confirmed' }, startsAt: { lt: horizon }, endsAt: { gt: now } }, include: { plan: true }, orderBy: { startsAt: 'asc' } }),
  ]);
  const conflicts: string[] = [];
  for (let i = 0; i < classes.length; i++) for (let j = i + 1; j < classes.length; j++) {
    const a = classes[i], b = classes[j];
    const termOverlaps = (!a.effectiveTo || a.effectiveTo >= b.effectiveFrom) && (!b.effectiveTo || b.effectiveTo >= a.effectiveFrom);
    if (a.weekday === b.weekday && termOverlaps && clockMinutes(a.startsAt) < clockMinutes(b.endsAt) && clockMinutes(a.endsAt) > clockMinutes(b.startsAt)) conflicts.push(`${a.subject.name} overlaps ${b.subject.name} on ${['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][a.weekday]}.`);
  }
  for (const event of events) for (const session of sessions) if (intersects(event, session)) conflicts.push(`${session.title} overlaps calendar event “${event.title}”.`);
  for (let i = 0; i < sessions.length; i++) for (let j = i + 1; j < sessions.length; j++) if (intersects(sessions[i], sessions[j])) conflicts.push(`${sessions[i].title} overlaps another confirmed study session.`);
  const eventConflicts = events.filter((event, index) => events.slice(index + 1).some(other => intersects(event, other)));
  for (const event of eventConflicts) conflicts.push(`Calendar event “${event.title}” overlaps another event.`);
  const [openTasks, soonAssignments, soonExams] = await Promise.all([
    db.task.count({ where: { userId, completed: false, dueAt: { gt: now } } }),
    db.assignment.count({ where: { userId, completed: false, dueAt: { gt: now, lte: horizon } } }),
    db.exam.count({ where: { userId, startsAt: { gt: now, lte: horizon } } }),
  ]);
  return { timezone: user.timezone, classCount: classes.length, eventCount: events.length, sessionCount: sessions.length, openTasks, soonAssignments, soonExams, conflicts: [...new Set(conflicts)] };
}

export async function summarizeReminders(userId: string) {
  const now = new Date(), horizon = new Date(now.getTime() + 7 * 86400000);
  const [assignments, exams, unread] = await Promise.all([
    db.assignment.findMany({ where: { userId, completed: false, dueAt: { gt: now, lte: horizon } }, orderBy: { dueAt: 'asc' }, take: 8 }),
    db.exam.findMany({ where: { userId, startsAt: { gt: now, lte: horizon } }, orderBy: { startsAt: 'asc' }, take: 8 }),
    db.notification.count({ where: { userId, readAt: null } }),
  ]);
  const rows = [
    ...assignments.map(a => ({ title: a.title, kind: 'Assignment', at: a.dueAt })),
    ...exams.map(e => ({ title: e.title, kind: 'Exam', at: e.startsAt })),
  ].sort((a, b) => a.at.getTime() - b.at.getTime());
  return { rows, unread };
}
