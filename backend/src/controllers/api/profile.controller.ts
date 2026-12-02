import type { Request, Response } from 'express';
import { z } from 'zod';
import { db } from '../../config/db.ts';
const timezone = z.string().trim().min(1).max(80).refine(value => {
  try { new Intl.DateTimeFormat('en', { timeZone: value }); return true; } catch { return false; }
}, 'Choose a valid IANA timezone, such as Asia/Kolkata.');
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const profileInput = z.object({
  name: z.string().trim().min(2).max(80), timezone,
  dailyStudyMinutes: z.number().int().min(30).max(480),
  sessionMinutes: z.number().int().min(15).max(90),
  studyStart: clock, studyEnd: clock,
  studyDays: z.array(z.number().int().min(0).max(6)).min(1).max(7).refine(days => new Set(days).size === days.length, 'Choose each day only once.'),
}).strict().refine(v => v.studyStart < v.studyEnd, 'Study end must follow study start on the same day.').refine(v => v.sessionMinutes <= v.dailyStudyMinutes, 'Session length cannot exceed your daily budget.');
const profileSelect = { id: true, name: true, email: true, timezone: true, onboardingCompleted: true, dailyStudyMinutes: true, sessionMinutes: true, studyStart: true, studyEnd: true, studyDays: true } as const;
export async function getProfile(req: Request, res: Response) {
  res.json(await db.user.findUniqueOrThrow({ where: { id: req.userId! }, select: profileSelect }));
}
export async function updateProfile(req: Request, res: Response) {
  const data = profileInput.parse(req.body);
  res.json(await db.user.update({ where: { id: req.userId! }, data, select: profileSelect }));
}
