import { z } from 'zod';
import { db } from '../config/db.ts';
import { academic } from '../repositories/academic.repository.ts';
import { buildPlan, type PlanSource } from '../algorithms/priority.ts';
import { planInput } from '../validators/academic.ts';
import { HttpError } from '../middleware/errors.ts';
export async function createTaskProposal(userId: string, availableMinutes?: number) {
  const preferences = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { dailyStudyMinutes: true, sessionMinutes: true } });
  availableMinutes = availableMinutes ?? preferences.dailyStudyMinutes;
  planInput.parse({ availableMinutes });
  const [assignments, exams, existing] = await Promise.all([academic.assignments(userId), academic.exams(userId), academic.tasks(userId)]);
  const booked = new Map<string, number>();
  for (const task of existing) {
    const key = `${task.sourceKind}:${task.sourceId}`;
    booked.set(key, (booked.get(key) ?? 0) + task.minutes);
  }
  const sources: PlanSource[] = [
    ...assignments.filter(a => !a.completed).map(a => ({ id: a.id, title: a.title, subject: a.subject, dueAt: a.dueAt.toISOString(), minutes: Math.max(0, a.estimatedMinutes - (booked.get(`assignment:${a.id}`) ?? 0)), priority: a.priority, kind: 'assignment' as const })),
    ...exams.map(e => ({ id: e.id, title: e.title, subject: e.subject, dueAt: e.startsAt.toISOString(), minutes: Math.max(0, e.preparationMinutes - (booked.get(`exam:${e.id}`) ?? 0)), priority: 'high', kind: 'exam' as const })),
  ];
  const tasks = buildPlan(sources, availableMinutes, new Date(), preferences.sessionMinutes);
  if (!tasks.length) throw new HttpError(422, 'No unscheduled work with a future deadline. Add an assignment or exam, or update an overdue deadline.');
  const proposal = await db.proposal.create({ data: { userId, payload: tasks, expiresAt: new Date(Date.now() + 30 * 60000) } });
  return ({ ...proposal, tasks, mode: 'rules', notice: 'This is a priority-based task breakdown. This plan has no calendar time slots or conflict checks. Confirming it saves study tasks.' });
}
