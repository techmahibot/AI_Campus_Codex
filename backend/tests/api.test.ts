import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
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
  assert.equal((await request('/timetable', 'POST', { subjectId: classItem.data.subjectId, weekday: today.getUTCDay(), startsAt: '09:30', endsAt: '10:30', effectiveFrom: new Date(Date.now() - 86400000).toISOString() }, chavi)).status, 409);
  const attendance = await request('/attendance', 'POST', { timetableId: classItem.data.id, classDate: new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate(), 12)).toISOString(), status: 'present', note: '' }, chavi);
  assert.equal(attendance.status, 201);
  assert.equal((await request('/attendance', 'GET', undefined, mahi)).data.length, 0);
  const startsAt = new Date(Date.now() + 3 * 86400000), endsAt = new Date(startsAt.getTime() + 60 * 60000);
  const event = await request('/calendar/events', 'POST', { title: 'Club meeting', startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString(), kind: 'personal' }, chavi);
  assert.equal(event.status, 201);
  assert.equal((await request('/calendar/events', 'POST', { title: 'Overlap', startsAt: new Date(startsAt.getTime() + 5 * 60000).toISOString(), endsAt: endsAt.toISOString() }, chavi)).status, 409);
  const analytics = await request('/analytics', 'GET', undefined, chavi);
  assert.equal(analytics.status, 200);
  assert.equal(analytics.data.attendance.present, 1);
});
test('study scheduling proposes free blocks, confirms explicitly, and rechecks conflicts', async () => {
  assert.equal((await request('/assignments', 'POST', { title: 'Scheduling test task', subject: 'Web Design', dueAt: new Date(Date.now() + 5 * 86400000).toISOString(), estimatedMinutes: 90, priority: 'high' }, chavi)).status, 201);
  const proposedTasks = await request('/plans', 'POST', { availableMinutes: 90 }, chavi);
  assert.equal(proposedTasks.status, 201);
  const saved = await request(`/plans/${proposedTasks.data.id}/confirm`, 'POST', undefined, chavi);
  assert.ok(saved.data.tasks.length > 0);
  const task = saved.data.tasks[0];
  const windowStart = new Date(Date.now() + 2 * 3600000), windowEnd = new Date(Date.now() + 6 * 86400000);
  const schedule = await request('/study-plans/proposals', 'POST', { taskIds: [task.id], windowStart: windowStart.toISOString(), windowEnd: windowEnd.toISOString(), timezone: 'UTC' }, chavi);
  assert.equal(schedule.status, 201);
  assert.ok(schedule.data.sessions.length > 0);
  assert.equal((await request(`/study-plans/${schedule.data.id}/confirm`, 'POST', undefined, mahi)).status, 404);
  const slot = schedule.data.sessions[0];
  assert.equal((await request('/calendar/events', 'POST', { title: 'New commitment', startsAt: slot.startsAt, endsAt: slot.endsAt, kind: 'personal' }, chavi)).status, 201);
  assert.equal((await request(`/study-plans/${schedule.data.id}/confirm`, 'POST', undefined, chavi)).status, 409);
  assert.equal((await request(`/study-plans/${schedule.data.id}`, 'DELETE', undefined, chavi)).status, 204);
});
test('reminder generation is idempotent and reminders are account scoped', async () => {
  const dueAt = new Date(Date.now() + 3 * 3600000).toISOString();
  assert.equal((await request('/assignments', 'POST', { title: 'Reminder target', subject: 'Web', dueAt, estimatedMinutes: 30 }, chavi)).status, 201);
  const { generateReminders } = await import('../src/jobs/reminders.ts');
  await generateReminders();
  const first = await request('/notifications', 'GET', undefined, chavi);
  assert.ok(first.data.some((item: { title: string }) => item.title === 'Assignment due soon'));
  const count = first.data.length;
  await generateReminders();
  assert.equal((await request('/notifications', 'GET', undefined, chavi)).data.length, count);
  assert.equal((await request('/notifications', 'GET', undefined, mahi)).data.length, 0);
});
test('authenticated realtime notification delivery is restricted to the owning account', async () => {
  const dueAt = new Date(Date.now() + 4 * 3600000).toISOString();
  assert.equal((await request('/assignments', 'POST', { title: 'Realtime reminder target', subject: 'Web', dueAt, estimatedMinutes: 30 }, chavi)).status, 201);
  const { attachAuthenticatedSockets } = await import('../src/realtime/socket.ts');
  const realtimeHttp = createServer();
  await new Promise<void>(resolve => realtimeHttp.listen(0, '127.0.0.1', resolve));
  const address = realtimeHttp.address(); assert.ok(address && typeof address !== 'string');
  const realtime = attachAuthenticatedSockets(realtimeHttp, [], process.env.JWT_SECRET!);
  const origin = `http://127.0.0.1:${address.port}`;
  const owner = socketClient(origin, { auth: { token: chavi }, reconnection: false });
  const other = socketClient(origin, { auth: { token: mahi }, reconnection: false });
  try {
    await Promise.all([new Promise<void>((resolve, reject) => { owner.once('connect', resolve); owner.once('connect_error', reject); }), new Promise<void>((resolve, reject) => { other.once('connect', resolve); other.once('connect_error', reject); })]);
    const eventForOwner = new Promise<{ title: string }>(resolve => owner.once('notification', resolve));
    let leaked = false;
    other.on('notification', () => { leaked = true; });
    const { generateReminders } = await import('../src/jobs/reminders.ts');
    await generateReminders(realtime);
    const notification = await eventForOwner;
    assert.equal(notification.title, 'Assignment due soon');
    assert.equal(leaked, false);
    const { default: jwt } = await import('jsonwebtoken');
    const denied = socketClient(origin, { auth: { token: jwt.sign({ sub: 'anyone' }, process.env.JWT_SECRET!, { expiresIn: '1m' }) }, reconnection: false });
    const unauthorized = await new Promise<string>(resolve => denied.once('connect_error', error => resolve(error.message)));
    assert.equal(unauthorized, 'Unauthorized');
    denied.disconnect();
  } finally {
    owner.disconnect(); other.disconnect();
    await new Promise<void>(resolve => realtime.close(() => resolve()));
  }
});
test('rule-based chat is labeled and history is isolated', async () => {
  const chat = await request('/chat', 'POST', { message: 'What should I do first?' });
  assert.equal(chat.status, 200);
  assert.equal(chat.data.mode, 'rules');
  assert.match(chat.data.reply, /not configured/);
  assert.equal((await request('/chat')).data.length, 2);
  assert.equal((await request('/chat', 'GET', undefined, chavi)).data.length, 0);
});
test('LangGraph routes scheduling, conflict, and reminder requests to specialist nodes', async () => {
  const scheduling = await request('/chat', 'POST', { message: 'When can I study this week?' }, chavi);
  assert.deepEqual(scheduling.data.trace, ['retrieve_context', 'priority', 'orchestrator', 'scheduling']);
  assert.match(scheduling.data.reply, /Study planner/);
  const conflicts = await request('/chat', 'POST', { message: 'Do I have any calendar conflicts?' }, chavi);
  assert.deepEqual(conflicts.data.trace, ['retrieve_context', 'priority', 'orchestrator', 'conflict_detection']);
  const reminders = await request('/chat', 'POST', { message: 'What deadlines are due this week?' }, chavi);
  assert.deepEqual(reminders.data.trace, ['retrieve_context', 'priority', 'orchestrator', 'reminder']);
});
test('LangGraph routes explicit planning commands to a reviewable proposal without saving tasks', async () => {
  const dueAt = new Date(Date.now() + 3 * 86400000).toISOString();
  const savedBefore = (await request('/tasks', 'GET', undefined, chavi)).data.length;
  assert.equal((await request('/assignments', 'POST', { title: 'UI report', subject: 'Web', dueAt, estimatedMinutes: 120 }, chavi)).status, 201);
  const result = await request('/chat', 'POST', { message: 'Plan my studies for 90 minutes' }, chavi);
  assert.equal(result.status, 200);
  assert.deepEqual(result.data.trace, ['retrieve_context', 'priority', 'orchestrator', 'planning', 'await_confirmation']);
  assert.equal(result.data.proposal.tasks.reduce((n: number, t: { minutes: number }) => n + t.minutes, 0), 90);
  assert.equal((await request('/tasks', 'GET', undefined, chavi)).data.length, savedBefore);
});
test('completed assignment updates dashboard and persists through a new Prisma connection', async () => {
  assert.equal((await request(`/assignments/${assignmentId}`, 'PATCH', { completed: true })).status, 200);
  await database.$disconnect();
  const dashboard = await request('/dashboard');
  assert.equal(dashboard.data.stats.pending, 0);
  assert.equal(dashboard.data.stats.completed, 1);
});
test('refresh rotates token; old cookie and logged-out cookie cannot be reused', async () => {
  oldRefresh = refreshToken;
  const refreshed = await request('/auth/refresh', 'POST', undefined, '', refreshToken);
  assert.equal(refreshed.status, 200);
  mahi = refreshed.data.accessToken;
  refreshToken = refreshed.cookie;
  assert.notEqual(refreshToken, oldRefresh);
  assert.equal((await request('/auth/refresh', 'POST', undefined, '', oldRefresh)).status, 401);
  assert.equal((await request('/auth/logout', 'POST', undefined, '', refreshToken)).status, 204);
  assert.equal((await request('/auth/refresh', 'POST', undefined, '', refreshToken)).status, 401);
});
