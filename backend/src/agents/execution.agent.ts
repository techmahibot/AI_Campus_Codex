import { z } from 'zod';
import { db } from '../config/db.ts';
import { HttpError } from '../middleware/errors.ts';
const taskPayload = z.array(z.object({ title: z.string(), subject: z.string(), dueAt: z.string().datetime(), minutes: z.number().int().positive(), sourceId: z.string(), sourceKind: z.enum(['assignment', 'exam']) }));
export async function executeTaskProposal(userId: string, id: string) {
  const result = await db.$transaction(async tx => {
    const proposal = await tx.proposal.findFirst({ where: { id, userId } });
    if (!proposal) throw new HttpError(404, 'Plan not found.');
    if (proposal.status === 'confirmed') return tx.task.findMany({ where: { proposalId: id, userId } });
    if (proposal.status !== 'pending') throw new HttpError(409, 'Plan is no longer pending.');
    if (proposal.expiresAt <= new Date()) throw new HttpError(410, 'Plan expired. Generate a fresh plan.');
    const tasks = taskPayload.parse(proposal.payload);
    for (const task of tasks) {
      const source = task.sourceKind === 'assignment'
        ? await tx.assignment.findFirst({ where: { id: task.sourceId, userId, completed: false } })
        : await tx.exam.findFirst({ where: { id: task.sourceId, userId } });
      if (!source || new Date(task.dueAt) <= new Date() || ('dueAt' in source ? source.dueAt : source.startsAt).toISOString() !== task.dueAt) throw new HttpError(409, 'Academic data changed. Generate a fresh plan.');
    }
    for (const key of new Set(tasks.map(t => `${t.sourceKind}:${t.sourceId}`))) {
      const sample = tasks.find(t => `${t.sourceKind}:${t.sourceId}` === key)!;
      const allocated = await tx.task.aggregate({ where: { userId, sourceKind: sample.sourceKind, sourceId: sample.sourceId }, _sum: { minutes: true } });
      const source = sample.sourceKind === 'assignment'
        ? await tx.assignment.findUniqueOrThrow({ where: { id: sample.sourceId } })
        : await tx.exam.findUniqueOrThrow({ where: { id: sample.sourceId } });
      const effort = 'estimatedMinutes' in source ? source.estimatedMinutes : source.preparationMinutes;
      const requested = tasks.filter(t => `${t.sourceKind}:${t.sourceId}` === key).reduce((sum, t) => sum + t.minutes, 0);
      if ((allocated._sum.minutes ?? 0) + requested > effort) throw new HttpError(409, 'Work has already been planned. Generate a fresh proposal.');
    }
    // Claim the proposal before creating tasks; repeated confirmation is idempotent.
    const claimed = await tx.proposal.updateMany({ where: { id, userId, status: 'pending' }, data: { status: 'confirmed' } });
    if (claimed.count !== 1) return tx.task.findMany({ where: { proposalId: id, userId } });
    await tx.task.createMany({ data: tasks.map(task => ({ ...task, proposalId: id, userId })) });
    return tx.task.findMany({ where: { proposalId: id, userId } });
  }, { isolationLevel: 'Serializable' });
  return { tasks: result };
}
