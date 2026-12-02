import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import type { Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { db } from '../../config/db.ts';
import { env } from '../../config/env.ts';
import { HttpError } from '../../middleware/errors.ts';

const key = () => {
  if (!env.GOOGLE_TOKEN_ENCRYPTION_KEY || env.GOOGLE_TOKEN_ENCRYPTION_KEY.length < 32) throw new HttpError(503, 'Google Calendar requires a token-encryption key of at least 32 characters.');
  return createHash('sha256').update(env.GOOGLE_TOKEN_ENCRYPTION_KEY).digest();
};
const encrypt = (plain: string) => { const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', key(), iv), data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]); return `${iv.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}.${data.toString('base64url')}`; };
const decrypt = (sealed: string) => { const [iv, tag, data] = sealed.split('.'), decipher = createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64url')); decipher.setAuthTag(Buffer.from(tag, 'base64url')); return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8'); };
function requireGoogle() { if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) throw new HttpError(503, 'Google Calendar is awaiting setup by the workspace administrator. Please try again after setup is complete.'); }
export async function status(req: Request, res: Response) {
  const account = await db.integrationAccount.findUnique({ where: { userId_provider: { userId: req.userId!, provider: 'google_calendar' } }, select: { externalAccountId: true, scopes: true, createdAt: true } });
  const configured = !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.GOOGLE_TOKEN_ENCRYPTION_KEY.length >= 32);
  res.json({ configured, connected: !!account, email: account?.externalAccountId ?? null, scopes: account?.scopes ?? '' });
}
export async function connect(req: Request, res: Response) {
  requireGoogle(); key();
  const state = jwt.sign({ sub: req.userId, purpose: 'google-calendar-oauth' }, env.JWT_SECRET, { expiresIn: '10m', issuer: 'campuspilot', audience: 'google-calendar' });
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.searchParams.set('client_id', env.GOOGLE_CLIENT_ID); url.searchParams.set('redirect_uri', env.GOOGLE_REDIRECT_URI);
  url.searchParams.set('response_type', 'code'); url.searchParams.set('scope', 'openid email https://www.googleapis.com/auth/calendar.events');
  url.searchParams.set('access_type', 'offline'); url.searchParams.set('prompt', 'consent'); url.searchParams.set('state', state);
  res.json({ url: url.toString() });
}
export async function callback(req: Request, res: Response) {
  const code = typeof req.query.code === 'string' ? req.query.code : '', state = typeof req.query.state === 'string' ? req.query.state : '';
  const returnTo = new URL(env.WEB_ORIGIN);
  returnTo.searchParams.set('page', 'Calendar');
  try {
    requireGoogle(); key();
    if (!code || !state) throw new Error('missing_callback_parameters');
    const payload = jwt.verify(state, env.JWT_SECRET, { algorithms: ['HS256'], issuer: 'campuspilot', audience: 'google-calendar' });
    if (typeof payload === 'string' || payload.purpose !== 'google-calendar-oauth' || typeof payload.sub !== 'string') throw new Error('invalid_state');
    const tokenResponse = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ code, client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, redirect_uri: env.GOOGLE_REDIRECT_URI, grant_type: 'authorization_code' }) });
    const tokens = await tokenResponse.json() as { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string; error?: string };
    if (!tokenResponse.ok || !tokens.access_token) throw new Error('token_exchange_failed');
    const profileResponse = await fetch('https://openidconnect.googleapis.com/v1/userinfo', { headers: { Authorization: `Bearer ${tokens.access_token}` } });
    const profile = profileResponse.ok ? await profileResponse.json() as { email?: string } : {};
    const prior = await db.integrationAccount.findUnique({ where: { userId_provider: { userId: payload.sub, provider: 'google_calendar' } } });
    await db.integrationAccount.upsert({ where: { userId_provider: { userId: payload.sub, provider: 'google_calendar' } }, create: { userId: payload.sub, provider: 'google_calendar', externalAccountId: profile.email ?? null, accessTokenEncrypted: encrypt(tokens.access_token), refreshTokenEncrypted: tokens.refresh_token ? encrypt(tokens.refresh_token) : null, expiresAt: new Date(Date.now() + (tokens.expires_in ?? 3600) * 1000), scopes: tokens.scope ?? '' }, update: { externalAccountId: profile.email ?? prior?.externalAccountId ?? null, accessTokenEncrypted: encrypt(tokens.access_token), refreshTokenEncrypted: tokens.refresh_token ? encrypt(tokens.refresh_token) : prior?.refreshTokenEncrypted ?? null, expiresAt: new Date(Date.now() + (tokens.expires_in ?? 3600) * 1000), scopes: tokens.scope ?? prior?.scopes ?? '' } });
    returnTo.searchParams.set('google_calendar', 'connected');
  } catch {
    returnTo.searchParams.set('google_calendar', 'error');
  }
  res.redirect(returnTo.toString());
}
async function freshToken(userId: string) {
  let account = await db.integrationAccount.findUnique({ where: { userId_provider: { userId, provider: 'google_calendar' } } });
  if (!account?.accessTokenEncrypted) throw new HttpError(409, 'Connect Google Calendar first.');
  if (account.expiresAt && account.expiresAt.getTime() > Date.now() + 60_000) return { account, accessToken: decrypt(account.accessTokenEncrypted) };
  if (!account.refreshTokenEncrypted) throw new HttpError(409, 'Reconnect Google Calendar to renew access.');
  requireGoogle();
  const response = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ refresh_token: decrypt(account.refreshTokenEncrypted), client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, grant_type: 'refresh_token' }) });
  const result = await response.json() as { access_token?: string; expires_in?: number };
  if (!response.ok || !result.access_token) throw new HttpError(409, 'Google access expired. Reconnect the calendar.');
  account = await db.integrationAccount.update({ where: { id: account.id }, data: { accessTokenEncrypted: encrypt(result.access_token), expiresAt: new Date(Date.now() + (result.expires_in ?? 3600) * 1000) } });
  return { account, accessToken: result.access_token };
}
type GoogleEvent = {
  id?: string;
  status?: string;
  summary?: string;
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
  extendedProperties?: { private?: { campusPilotEventId?: string } };
};
function googleDate(value?: { dateTime?: string; date?: string }) {
  if (value?.dateTime) return new Date(value.dateTime);
  if (value?.date) return new Date(`${value.date}T00:00:00.000Z`);
  return null;
}
async function listGoogleEvents(accessToken: string, initialSyncToken: string | null) {
  const events: GoogleEvent[] = [];
  let pageToken: string | undefined;
  let nextSyncToken: string | undefined;
  do {
    const url = new URL('https://www.googleapis.com/calendar/v3/calendars/primary/events');
    url.searchParams.set('showDeleted', 'true');
    url.searchParams.set('singleEvents', 'true');
    url.searchParams.set('maxResults', '2500');
    if (initialSyncToken) url.searchParams.set('syncToken', initialSyncToken);
    if (pageToken) url.searchParams.set('pageToken', pageToken);
    const response = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } });
    if (!response.ok) {
      const result = await response.json().catch(() => ({})) as { error?: { message?: string } };
      throw Object.assign(new HttpError(502, result.error?.message ?? 'Google Calendar could not list events.'), { googleStatus: response.status });
    }
    const result = await response.json() as { items?: GoogleEvent[]; nextPageToken?: string; nextSyncToken?: string };
    events.push(...(result.items ?? []));
    pageToken = result.nextPageToken;
    if (result.nextSyncToken) nextSyncToken = result.nextSyncToken;
  } while (pageToken);
  return { events, nextSyncToken };
}
export async function deleteGoogleEventForUser(userId: string, eventId: string) {
  const { accessToken } = await freshToken(userId);
  const response = await fetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(eventId)}`, { method: 'DELETE', headers: { Authorization: `Bearer ${accessToken}` } });
  if (!response.ok && response.status !== 404 && response.status !== 410) {
    const result = await response.json().catch(() => ({})) as { error?: { message?: string } };
    throw new HttpError(502, result.error?.message ?? 'Google Calendar could not delete this event.');
  }
}
export async function syncEvents(req: Request, res: Response) {
  const input = z.object({ start: z.string().datetime({ offset: true }), end: z.string().datetime({ offset: true }) }).strict().parse(req.body);
  const start = new Date(input.start), end = new Date(input.end);
  if (end <= start || end.getTime() - start.getTime() > 90 * 86400000) throw new HttpError(400, 'Choose a valid calendar sync window of 90 days or less.');
  const { account, accessToken } = await freshToken(req.userId!);
  let listed: Awaited<ReturnType<typeof listGoogleEvents>>;
  let expiredSyncToken = false;
  let expiredTokenDeletions = 0;
  try {
    listed = await listGoogleEvents(accessToken, account.syncToken);
  } catch (error) {
    if ((error as { googleStatus?: number }).googleStatus !== 410 || !account.syncToken) throw error;
    expiredSyncToken = true;
    listed = await listGoogleEvents(accessToken, null);
  }
  if (expiredSyncToken) {
    const liveRemoteIds = new Set(listed.events.filter(event => event.id && event.status !== 'cancelled').map(event => event.id!));
    const linked = await db.calendarEvent.findMany({ where: { userId: req.userId!, externalId: { not: null } }, select: { id: true, externalId: true } });
    for (const event of linked) if (event.externalId && !liveRemoteIds.has(event.externalId)) { await db.calendarEvent.delete({ where: { id: event.id } }); expiredTokenDeletions++; }
  }
  let imported = 0, updated = 0, deleted = expiredTokenDeletions, created = 0, unchanged = 0;
  for (const remote of listed.events) {
    if (!remote.id) continue;
    const existing = await db.calendarEvent.findFirst({ where: { userId: req.userId!, externalId: remote.id } });
    if (remote.status === 'cancelled') {
      if (existing) { await db.calendarEvent.delete({ where: { id: existing.id } }); deleted++; }
      continue;
    }
    const startsAt = googleDate(remote.start), endsAt = googleDate(remote.end);
    if (!startsAt || !endsAt || Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime()) || endsAt <= startsAt) continue;
    const linkedId = remote.extendedProperties?.private?.campusPilotEventId;
    const linkedLocal = linkedId ? await db.calendarEvent.findFirst({ where: { id: linkedId, userId: req.userId! } }) : null;
    const local = existing ?? linkedLocal;
    if (local) {
      const changed = local.title !== (remote.summary || 'Untitled event') || local.startsAt.getTime() !== startsAt.getTime() || local.endsAt.getTime() !== endsAt.getTime() || local.externalId !== remote.id;
      if (changed) {
        await db.calendarEvent.update({ where: { id: local.id }, data: { title: remote.summary || 'Untitled event', startsAt, endsAt, externalId: remote.id } });
        updated++;
      } else unchanged++;
    } else {
      await db.calendarEvent.create({ data: { userId: req.userId!, title: remote.summary || 'Untitled event', startsAt, endsAt, kind: 'google', externalId: remote.id } });
      imported++;
    }
  }
  const localEvents = await db.calendarEvent.findMany({ where: { userId: req.userId!, externalId: null, startsAt: { lt: end }, endsAt: { gt: start } }, orderBy: { startsAt: 'asc' } });
  for (const event of localEvents) {
    const response = await fetch('https://www.googleapis.com/calendar/v3/calendars/primary/events', { method: 'POST', headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ summary: event.title, start: { dateTime: event.startsAt.toISOString() }, end: { dateTime: event.endsAt.toISOString() }, extendedProperties: { private: { campusPilotEventId: event.id } } }) });
    const result = await response.json() as { id?: string; error?: { message?: string } };
    if (!response.ok || !result.id) throw new HttpError(502, result.error?.message ?? 'Google Calendar could not save an event. Earlier events may already have synced.');
    await db.calendarEvent.updateMany({ where: { id: event.id, userId: req.userId!, externalId: null }, data: { externalId: result.id } }); created++;
  }
  if (listed.nextSyncToken) await db.integrationAccount.update({ where: { id: account.id }, data: { syncToken: listed.nextSyncToken } });
  res.json({ imported, updated, deleted, created, unchanged, account: account.externalAccountId, message: 'Google Calendar changes were imported and local events in the selected date range were uploaded.' });
}
