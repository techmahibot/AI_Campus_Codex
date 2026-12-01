import jwt from 'jsonwebtoken';
import type { RequestHandler } from 'express';
import { env } from '../config/env.ts';
import { HttpError } from './errors.ts';
export const auth: RequestHandler = (req, _res, next) => {
  try {
    const token = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
    if (!token) throw new Error();
    const payload = jwt.verify(token, env.JWT_SECRET, { algorithms: ['HS256'], issuer: 'campuspilot', audience: 'campuspilot-web' });
    if (typeof payload === 'string' || typeof payload.sub !== 'string') throw new Error();
    req.userId = payload.sub;
    next();
  } catch { next(new HttpError(401, 'Please sign in again.')); }
};
export const originGuard: RequestHandler = (req, _res, next) => {
  const origin = req.headers.origin;
  let allowed = !origin || origin === env.WEB_ORIGIN;
  if (!allowed && env.NODE_ENV === 'development') {
    try {
      const expected = new URL(env.WEB_ORIGIN), actual = new URL(origin!);
      const local = new Set(['localhost', '127.0.0.1']);
      allowed = local.has(expected.hostname) && local.has(actual.hostname) && expected.protocol === actual.protocol && expected.port === actual.port;
    } catch { allowed = false; }
  }
  if (!allowed) return next(new HttpError(403, 'Origin is not allowed.'));
  next();
};
// Single-process limiter; replace with a shared store before running multiple instances.
export function rateLimit(max: number, windowMs: number): RequestHandler {
  const entries = new Map<string, { count: number; until: number }>();
  const timer = setInterval(() => { for (const [ip, entry] of entries) if (entry.until < Date.now()) entries.delete(ip); }, windowMs);
  timer.unref();
  return (req, res, next) => {
    const key = req.ip ?? 'unknown';
    let entry = entries.get(key);
    if (!entry || entry.until <= Date.now()) { entry = { count: 0, until: Date.now() + windowMs }; entries.set(key, entry); }
    if (++entry.count > max) { res.setHeader('Retry-After', Math.ceil((entry.until - Date.now()) / 1000)); return next(new HttpError(429, 'Too many requests. Try again shortly.')); }
    next();
  };
}
