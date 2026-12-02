import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createCipheriv, createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { Server as SocketServer } from 'socket.io';
import { io as socketClient } from 'socket.io-client';
process.env.DATABASE_URL = 'postgresql://postgres:postgres@127.0.0.1:55439/postgres?connection_limit=1';
process.env.JWT_SECRET = 'test-secret-with-at-least-32-characters-only-for-tests';
process.env.NODE_ENV = 'test';
process.env.AI_PROVIDER = 'none';
process.env.GOOGLE_CLIENT_ID = 'google-test-client';
process.env.GOOGLE_CLIENT_SECRET = 'google-test-secret';
process.env.GOOGLE_TOKEN_ENCRYPTION_KEY = 'test-google-encryption-key-at-least-32-characters';
process.env.PUSH_VAPID_PUBLIC_KEY = 'BFQS3fLtYGYhE2jRrxu1tPW-GeKEBBdVShqgne4FpmrktpSKVXOvfRmhBqgeA2GqVw5nr1_58grFblQ38RRTdEc';
process.env.PUSH_VAPID_PRIVATE_KEY = 'PEnPfeqDwiFMG59yo9VvkDsSgWX-ZXHsXzimneaS44I';
process.env.PUSH_SUBSCRIPTION_ENCRYPTION_KEY = 'test-push-subscription-encryption-key-is-long-enough';
let pg: PGlite, socket: PGLiteSocketServer, http: Server;
let base = '', mahi = '', chavi = '', assignmentId = '', planId = '', refreshToken = '', oldRefresh = '';
let database: (typeof import('../src/config/db.ts'))['db'];
async function request(path: string, method = 'GET', body?: unknown, token = mahi, cookie?: string) {
  const response = await fetch(`${base}${path}`, { method, headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(cookie ? { Cookie: cookie } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const data = response.status === 204 ? null : await response.json();
  return { status: response.status, data, cookie: response.headers.get('set-cookie')?.split(';')[0] ?? '' };
}
before(async () => {
  pg = await PGlite.create();
  await pg.exec(await readFile(new URL('../prisma/migrations/20261201_initial/migration.sql', import.meta.url), 'utf8'));
  await pg.exec(await readFile(new URL('../prisma/migrations/20261201_z_chavi_features/migration.sql', import.meta.url), 'utf8'));
  await pg.exec(await readFile(new URL('../prisma/migrations/20261202_google_calendar_sync/migration.sql', import.meta.url), 'utf8'));
  await pg.exec(await readFile(new URL('../prisma/migrations/20261203_browser_push/migration.sql', import.meta.url), 'utf8'));
  await pg.exec(await readFile(new URL('../prisma/migrations/20261204_study_rescheduling/migration.sql', import.meta.url), 'utf8'));
  await pg.exec(await readFile(new URL('../prisma/migrations/20261205_profile_preferences/migration.sql', import.meta.url), 'utf8'));
  socket = new PGLiteSocketServer({ db: pg, host: '127.0.0.1', port: 55439, maxConnections: 3 });
  await socket.start();
  const { app } = await import('../src/app.ts');
  database = (await import('../src/config/db.ts')).db;
  http = await new Promise<Server>(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const address = http.address();
  assert.ok(address && typeof address !== 'string');
  base = `http://127.0.0.1:${address.port}/api/v1`;
});
after(async () => { if (http) await new Promise<void>(resolve => http.close(() => resolve())); await database?.$disconnect(); await socket?.stop(); await pg?.close(); });
test('signup normalizes email; returns safe user and HttpOnly refresh cookie', async () => {
  const result = await request('/auth/signup', 'POST', { name: 'Mahi Singh', email: 'MAHI@example.com', password: 'Campus123!' }, '');
  assert.equal(result.status, 201);
  assert.equal(result.data.user.email, 'mahi@example.com');
  assert.equal(result.data.user.passwordHash, undefined);
  mahi = result.data.accessToken;
  refreshToken = result.cookie;
  assert.match(refreshToken, /^refreshToken=/);
  const second = await request('/auth/signup', 'POST', { name: 'Chavi Makana', email: 'chavi@example.com', password: 'Campus123!' }, '');
  assert.equal(second.status, 201);
  chavi = second.data.accessToken;
});
test('duplicate account and incorrect login produce controlled errors', async () => {
  assert.equal((await request('/auth/signup', 'POST', { name: 'Mahi', email: 'mahi@example.com', password: 'Campus123!' }, '')).status, 409);
  assert.equal((await request('/auth/login', 'POST', { email: 'mahi@example.com', password: 'wrong' }, '')).status, 401);
  assert.equal((await request('/auth/me', 'GET', undefined, '')).status, 401);
});
test('validation rejects invalid academic input and cross-origin mutations', async () => {
  assert.equal((await request('/assignments', 'POST', { title: '', dueAt: 'not-a-date' })).status, 400);
  const response = await fetch(`${base}/auth/refresh`, { method: 'POST', headers: { Origin: 'https://evil.example', Cookie: refreshToken } });
  assert.equal(response.status, 403);
});
test('create academic data and enforce account isolation on reads and mutations', async () => {
  const dueAt = new Date(Date.now() + 2 * 86400000).toISOString();
  const created = await request('/assignments', 'POST', { title: 'Database report', subject: 'DE', dueAt, estimatedMinutes: 120, priority: 'high' });
  assert.equal(created.status, 201);
  assignmentId = created.data.id;
  assert.equal((await request('/assignments', 'GET', undefined, chavi)).data.length, 0);
  assert.equal((await request(`/assignments/${assignmentId}`, 'PATCH', { completed: true }, chavi)).status, 404);
  assert.equal((await request(`/assignments/${assignmentId}`, 'DELETE', undefined, chavi)).status, 404);
  const exam = await request('/exams', 'POST', { title: 'DE final', subject: 'DE', startsAt: dueAt, preparationMinutes: 120 });
  assert.equal(exam.status, 201);
  assert.equal((await request('/dashboard')).data.stats.pending, 1);
});
test('plan preview creates no tasks; confirmation saves once and denies another user', async () => {
  const proposed = await request('/plans', 'POST', { availableMinutes: 120 });
  assert.equal(proposed.status, 201);
  planId = proposed.data.id;
  assert.equal(proposed.data.tasks.reduce((n: number, t: { minutes: number }) => n + t.minutes, 0), 120);
  assert.equal((await request('/tasks')).data.length, 0);
  assert.equal((await request(`/plans/${planId}/confirm`, 'POST', undefined, chavi)).status, 404);
  const confirmed = await request(`/plans/${planId}/confirm`, 'POST');
  assert.equal(confirmed.status, 200);
  const count = confirmed.data.tasks.length;
  assert.ok(count > 0);
  assert.equal((await request(`/plans/${planId}/confirm`, 'POST')).data.tasks.length, count);
  assert.equal((await request('/tasks')).data.length, count);
});
test('stale overlapping proposals cannot double-allocate source effort', async () => {
  const first = await request('/plans', 'POST', { availableMinutes: 120 });
  const stale = await request('/plans', 'POST', { availableMinutes: 120 });
  assert.equal(first.status, 201);
  assert.equal(stale.status, 201);
  assert.equal((await request(`/plans/${first.data.id}/confirm`, 'POST')).status, 200);
  assert.equal((await request(`/plans/${stale.data.id}/confirm`, 'POST')).status, 409);
});
test('onboarding, timetable, attendance, calendar and analytics stay account scoped', async () => {
  const onboarded = await request('/onboarding', 'POST', { timezone: 'UTC', subjects: ['Web Design'] }, chavi);
  assert.equal(onboarded.status, 200);
  assert.equal(onboarded.data.onboardingCompleted, true);
  assert.equal((await request('/subjects', 'GET', undefined, chavi)).data.length, 1);
  const today = new Date();
  const classItem = await request('/timetable', 'POST', { subjectId: onboarded.data ? (await request('/subjects', 'GET', undefined, chavi)).data[0].id : '', weekday: today.getUTCDay(), startsAt: '09:00', endsAt: '10:00', location: 'Room 2', effectiveFrom: new Date(Date.now() - 86400000).toISOString() }, chavi);
  assert.equal(classItem.status, 201);
  assert.equal((await request('/timetable', 'POST', { subjectId: classItem.data.subjectId, weekd