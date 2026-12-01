import type { Request, Response } from 'express';
import { db } from '../../config/db.ts';
import { academic } from '../../repositories/academic.repository.ts';
import { assignmentInput, assignmentUpdate, examInput, examUpdate, taskUpdate } from '../../validators/academic.ts';
import { priorityScore } from '../../algorithms/priority.ts';
import { HttpError } from '../../middleware/errors.ts';
export async function listAssignments(req: Request, res: Response) { res.json(await academic.assignments(req.userId!)); }
export async function createAssignment(req: Request, res: Response) { res.status(201).json(await db.assignment.create({ data: { ...assignmentInput.parse(req.body), userId: req.userId! } })); }
export async function updateAssignment(req: Request, res: Response) {
  const changed = await db.assignment.updateMany({ where: { id: String(req.params.id), userId: req.userId! }, data: assignmentUpdate.parse(req.body) });
  if (!changed.count) throw new HttpError(404, 'Assignment not found.');
  res.json({ updated: true });
}
export async function deleteAssignment(req: Request, res: Response) {
  const changed = await db.assignment.deleteMany({ where: { id: String(req.params.id), userId: req.userId! } });
  if (!changed.count) throw new HttpError(404, 'Assignment not found.');
  res.status(204).end();
}
export async function listExams(req: Request, res: Response) { res.json(await academic.exams(req.userId!)); }
export async function createExam(req: Request, res: Response) { res.status(201).json(await db.exam.create({ data: { ...examInput.parse(req.body), userId: req.userId! } })); }
export async function updateExam(req: Request, res: Response) {
  const changed = await db.exam.updateMany({ where: { id: String(req.params.id), userId: req.userId! }, data: examUpdate.parse(req.body) });
  if (!changed.count) throw new HttpError(404, 'Exam not found.');
  res.json({ updated: true });
}
export async function deleteExam(req: Request, res: Response) {
  const changed = await db.exam.deleteMany({ where: { id: String(req.params.id), userId: req.userId! } });
  if (!changed.count) throw new HttpError(404, 'Exam not found.');
  res.status(204).end();
}
export async function listTasks(req: Request, res: Response) { res.json(await academic.tasks(req.userId!)); }
export async function updateTask(req: Request, res: Response) {
  const changed = await db.task.updateMany({ where: { id: String(req.params.id), userId: req.userId! }, data: taskUpdate.parse(req.body) });
  if (!changed.count) throw new HttpError(404, 'Task not found.');
  res.json({ updated: true });
}
export async function dashboard(req: Request, res: Response) {
  const [assignments, exams, tasks] = await Promise.all([academic.assignments(req.userId!), academic.exams(req.userId!), academic.tasks(req.userId!)]);
  const now = new Date();
  res.json({ assignments, exams, tasks, stats: { pending: assignments.filter(a => !a.completed).length, completed: assignments.filter(a => a.completed).length, overdue: assignments.filter(a => !a.completed && a.dueAt < now).length, upcomingExams: exams.filter(e => e.startsAt >= now).length }, priorities: assignments.filter(a => !a.completed).map(a => ({ ...a, score: priorityScore(a, now) })).sort((a, b) => b.score - a.score) });
}
