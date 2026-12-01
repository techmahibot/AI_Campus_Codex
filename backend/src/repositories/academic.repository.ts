import { db } from '../config/db.ts';
export const academic = {
  assignments: (userId: string) => db.assignment.findMany({ where: { userId }, orderBy: { dueAt: 'asc' } }),
  exams: (userId: string) => db.exam.findMany({ where: { userId }, orderBy: { startsAt: 'asc' } }),
  tasks: (userId: string) => db.task.findMany({ where: { userId }, orderBy: { dueAt: 'asc' } }),
};
