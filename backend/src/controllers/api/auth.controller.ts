import { randomBytes, createHash } from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import type { Request, Response } from 'express';
import { db } from '../../config/db.ts';
import { env } from '../../config/env.ts';
import { HttpError } from '../../middleware/errors.ts';
const loginSchema = z.object({ email: z.string().trim().email().max(254).transform(v => v.toLowerCase()), password: z.string().min(1).max(72) });
const signupSchema = loginSchema.extend({ name: z.string().trim().min(2).max(80), password: z.string().min(8).max(72).refine(v => Buffer.byteLength(v) <= 72, 'Password must be at most 72 bytes.') });
const hash = (token: string) => createHash('sha256').update(token).digest('hex');
const cookieOptions = { httpOnly: true, secure: env.NODE_ENV === 'production', sameSite: 'strict' as const, path: '/api/v1/auth' };
const publicUser = (user: { id: string; name: string; email: string; timezone: string; onboardingCompleted: boolean }) => ({ id: user.id, name: user.name, email: user.email, timezone: user.timezone, onboardingCompleted: user.onboardingCompleted });
function credentials(user: { id: string; name: string; email: string; timezone: string; onboardingCompleted: boolean }, refresh: string, res: Response) {
  const accessToken = jwt.sign({}, env.JWT_SECRET, { subject: user.id, expiresIn: '15m', algorithm: 'HS256', issuer: 'campuspilot', audience: 'campuspilot-web' });
  res.cookie('refreshToken', refresh, { ...cookieOptions, maxAge: 7 * 86400000 });
  return { user: publicUser(user), accessToken };
}
async function newSession(user: { id: string; name: string; email: string; timezone: string; onboardingCompleted: boolean }, res: Response) {
  const refresh = randomBytes(48).toString('hex');
  await db.refreshToken.create({ data: { userId: user.id, tokenHash: hash(refresh), expiresAt: new Date(Date.now() + 7 * 86400000) } });
  return credentials(user, refresh, res);
}
function refreshCookie(req: Request) {
  const raw = req.headers.cookie?.split(';').map(v => v.trim()).find(v => v.startsWith('refreshToken='))?.slice(13);
  return raw && /^[a-f0-9]{96}$/.test(raw) ? raw : undefined;
}
export async function signup(req: Request, res: Response) {
  const data = signupSchema.parse(req.body);
  const user = await db.user.create({ data: { name: data.name, email: data.email, passwordHash: await bcrypt.hash(data.password, 12) } });
  res.status(201).json(await newSession(user, res));
}
export async function login(req: Request, res: Response) {
  const data = loginSchema.parse(req.body);
  const user = await db.user.findUnique({ where: { email: data.email } });
  const fallback = '$2a$12$C6UzMDM.H6dfI/f/IKcEe.7gypg0E0vTDKgZu35Xp0wF0SO7N5Zem';
  const valid = await bcrypt.compare(data.password, user?.passwordHash ?? fallback);
  if (!user || !valid) throw new HttpError(401, 'Incorrect email or password.');
  res.json(await newSession(user, res));
}
export async function refresh(req: Request, res: Response) {
  const token = refreshCookie(req);
  if (!token) throw new HttpError(401, 'Please sign in.');
  const replacement = randomBytes(48).toString('hex');
  const user = await db.$transaction(async tx => {
    const record = await tx.refreshToken.findUnique({ where: { tokenHash: hash(token) }, include: { user: true } });
    if (!record || record.expiresAt <= new Date()) throw new HttpError(401, 'Session expired. Please sign in.');
    // Conditional deletion ensures only one concurrent refresh can consume this token.
    const used = await tx.refreshToken.deleteMany({ where: { id: record.id, tokenHash: hash(token) } });
    if (used.count !== 1) throw new HttpError(401, 'Session already renewed.');
    await tx.refreshToken.create({ data: { userId: record.userId, tokenHash: hash(replacement), expiresAt: new Date(Date.now() + 7 * 86400000) } });
    return record.user;
  });
  res.json(credentials(user, replacement, res));
}
export async function logout(req: Request, res: Response) {
  const token = refreshCookie(req);
  if (token) await db.refreshToken.deleteMany({ where: { tokenHash: hash(token) } });
  res.clearCookie('refreshToken', cookieOptions);
  res.status(204).end();
}
export async function me(req: Request, res: Response) {
  const user = await db.user.findUnique({ where: { id: req.userId! }, select: { id: true, name: true, email: true, timezone: true, onboardingCompleted: true } });
  if (!user) throw new HttpError(401, 'Account not found.');
  res.json(user);
}
