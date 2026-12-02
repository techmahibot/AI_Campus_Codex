import { db } from '../config/db.ts';
import type { Server } from 'socket.io';
import { sendWebPush } from '../services/web-push.ts';

// Creates in-app reminders once per academic record. Delivery stays inside the app.
export async function generateReminders(io?: Server) {
  const now = new Date(), horizon = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  const [assignments, exams, sessions] = await Promise.all([
    db.assignment.findMany({ where: { completed: false, dueAt: { gt: now, lte: horizon } } }),
    db.exam.findMany({ where: { startsAt: { gt: now, lte: horizon } } }),
    db.studySession.findMany({ where: { completed: false, startsAt: { gt: now, lte: horizon }, plan: { status: 'confirmed' } }, include: { plan: true } }),
  ]);
  const data = [
    ...assignments.map(a => ({ userId: a.userId, title: 'Assignment due soon', body: `${a.title} is due within 24 hours.`, kind: 'assignment', scheduledFor: a.dueAt, dedupeKey: `assignment:${a.id}` })),
    ...exams.map(e => ({ userId: e.userId, title: 'Exam coming up', body: `${e.title} starts within 24 hours.`, kind: 'exam', scheduledFor: e.startsAt, dedupeKey: `exam:${e.id}` })),
    ...sessions.map(s => ({ userId: s.plan.userId, title: 'Study session coming up', body: `${s.title} starts within 24 hours.`, kind: 'study', scheduledFor: s.startsAt, dedupeKey: `study:${s.id}` })),
  ];
  let createdCount = 0, skippedCount = 0;
  for (const reminder of data) {
    try {
      const created = await db.notification.create({ data: reminder });
      createdCount++;
      io?.to(`user:${created.userId}`).emit('notification', { id: created.id, title: created.title, body: created.body, kind: created.kind, scheduledFor: created.scheduledFor, readAt: created.readAt });
      await sendWebPush(created.userId, { id: created.id, title: created.title, body: created.body, kind: created.kind });
    } catch (error) {
      const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
      if (code !== 'P2002') throw error;
      skippedCount++;
    }
  }
  return { created: createdCount, skipped: skippedCount };
}

export function startReminderJob(io?: Server) {
  void generateReminders(io).catch(error => console.error('Reminder generation failed:', error?.code ?? error?.name ?? 'unknown'));
  const timer = setInterval(() => void generateReminders(io).catch(error => console.error('Reminder generation failed:', error?.code ?? error?.name ?? 'unknown')), 5 * 60 * 1000);
  timer.unref();
  return () => clearInterval(timer);
}
