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
  assert.equal((await request('/analytics?attendanceTarget=100', 'GET', undefined, chavi)).data.perSubject[0].eligible, true);
  assert.equal((await request('/analytics?attendanceTarget=101', 'GET', undefined, chavi)).status, 400);
});
test('Google Calendar sync imports, updates and deletes remote events, exports local events and uses incremental tokens', async () => {
  const chaviId = (await request('/auth/me', 'GET', undefined, chavi)).data.id as string;
  const encryptionKey = createHash('sha256').update(process.env.GOOGLE_TOKEN_ENCRYPTION_KEY!).digest();
  const iv = Buffer.alloc(12, 7), cipher = createCipheriv('aes-256-gcm', encryptionKey, iv);
  const ciphertext = Buffer.concat([cipher.update('google-access-token', 'utf8'), cipher.final()]);
  const sealedToken = `${iv.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}.${ciphertext.toString('base64url')}`;
  await database.integrationAccount.create({ data: { userId: chaviId, provider: 'google_calendar', externalAccountId: 'chavi@gmail.com', accessTokenEncrypted: sealedToken, expiresAt: new Date(Date.now() + 3600000), scopes: 'https://www.googleapis.com/auth/calendar.events' } });
  const startsAt = new Date(Date.now() + 10 * 86400000), endsAt = new Date(startsAt.getTime() + 3600000);
  const old = await database.calendarEvent.create({ data: { userId: chaviId, title: 'Old Google title', startsAt, endsAt, externalId: 'remote-update' } });
  const removed = await database.calendarEvent.create({ data: { userId: chaviId, title: 'Deleted remotely', startsAt, endsAt, externalId: 'remote-delete' } });
  const remoteUpdated = { id: 'remote-update', summary: 'Updated in Google', start: { dateTime: startsAt.toISOString() }, end: { dateTime: endsAt.toISOString() } };
  const remoteNew = { id: 'remote-new', summary: 'Google study session', start: { dateTime: startsAt.toISOString() }, end: { dateTime: endsAt.toISOString() } };
  const realFetch = globalThis.fetch;
  const googleRequests: { url: URL; method: string; body?: string }[] = [];
  let listCount = 0;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.hostname !== 'www.googleapis.com') return realFetch(input, init);
    const method = init?.method ?? 'GET';
    googleRequests.push({ url, method, body: typeof init?.body === 'string' ? init.body : undefined });
    if (method === 'POST') return Response.json({ id: 'uploaded-local-event' }, { status: 200 });
    if (method === 'DELETE') return new Response(null, { status: 204 });
    listCount++;
    return Response.json(listCount === 1
      ? { items: [remoteUpdated, remoteNew, { id: 'remote-delete', status: 'cancelled' }], nextSyncToken: 'sync-token-1' }
      : { items: [remoteUpdated], nextSyncToken: 'sync-token-2' });
  }) as typeof fetch;
  try {
    const window = { start: new Date(Date.now() - 86400000).toISOString(), end: new Date(Date.now() + 60 * 86400000).toISOString() };
    const first = await request('/integrations/google/sync', 'POST', window, chavi);
    assert.equal(first.status, 200);
    assert.deepEqual({ imported: first.data.imported, updated: first.data.updated, deleted: first.data.deleted }, { imported: 1, updated: 1, deleted: 1 });
    assert.ok(first.data.created >= 1);
    assert.equal((await database.calendarEvent.findUnique({ where: { id: old.id } }))?.title, 'Updated in Google');
    assert.equal(await database.calendarEvent.findUnique({ where: { id: removed.id } }), null);
    const imported = await database.calendarEvent.findFirst({ where: { userId: chaviId, externalId: 'remote-new' } });
    assert.equal(imported?.kind, 'google');
    assert.equal((await database.integrationAccount.findUnique({ where: { userId_provider: { userId: chaviId, provider: 'google_calendar' } } }))?.syncToken, 'sync-token-1');
    const uploaded = googleRequests.find(call => call.method === 'POST');
    assert.equal(JSON.parse(uploaded?.body ?? '{}').extendedProperties.private.campusPilotEventId !== undefined, true);

    const second = await request('/integrations/google/sync', 'POST', window, chavi);
    assert.equal(second.status, 200);
    assert.equal(second.data.updated, 0);
    assert.equal(second.data.unchanged, 1);
    assert.equal(googleRequests.filter(call => call.method === 'POST').length, first.data.created);
    assert.equal(googleRequests.find(call => call.method === 'GET' && call.url.searchParams.has('syncToken'))?.url.searchParams.get('syncToken'), 'sync-token-1');
    assert.equal((await database.integrationAccount.findUnique({ where: { userId_provider: { userId: chaviId, provider: 'google_calendar' } } }))?.syncToken, 'sync-token-2');

    assert.equal((await request(`/calendar/events/${imported?.id}`, 'DELETE', undefined, chavi)).status, 204);
    assert.ok(googleRequests.some(call => call.method === 'DELETE' && call.url.pathname.endsWith('/remote-new')));
  } finally {
    globalThis.fetch = realFetch;
  }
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
test('confirmed study sessions can be proposed and confirmed at a new time', async () => {
  const dueAt = new Date(Date.now() + 12 * 86400000).toISOString();
  const assignment = await request('/assignments', 'POST', { title: 'Reschedule coursework', subject: 'Web Design', dueAt, estimatedMinutes: 60 }, chavi);
  const taskPlan = await request('/plans', 'POST', { availableMinutes: 60 }, chavi);
  const tasks = await request(`/plans/${taskPlan.data.id}/confirm`, 'POST', undefined, chavi);
  const taskId = tasks.data.tasks.find((task: { sourceId: string }) => task.sourceId === assignment.data.id)?.id ?? tasks.data.tasks[0].id;
  const window = { taskIds: [taskId], windowStart: new Date(Date.now() + 2 * 86400000).toISOString(), windowEnd: new Date(Date.now() + 5 * 86400000).toISOString(), timezone: 'UTC' };
  const firstProposal = await request('/study-plans/proposals', 'POST', window, chavi);
  assert.equal(firstProposal.status, 201);
  const firstPlan = await request(`/study-plans/${firstProposal.data.id}/confirm`, 'POST', undefined, chavi);
  assert.equal(firstPlan.status, 200);
  const replacement = await request('/study-plans/proposals', 'POST', { replacementForId: firstPlan.data.id, windowStart: window.windowStart, windowEnd: window.windowEnd, timezone: 'UTC' }, chavi);
  assert.equal(replacement.status, 201);
  assert.equal(replacement.data.sessions.length, firstPlan.data.sessions.length);
  assert.equal((await request(`/study-plans/${replacement.data.id}/confirm`, 'POST', undefined, chavi)).status, 200);
  const plans = await request('/study-plans', 'GET', undefined, chavi);
  assert.equal(plans.data.find((plan: { id: string }) => plan.id === firstPlan.data.id).status, 'rescheduled');
  assert.equal(plans.data.find((plan: { id: string }) => plan.id === replacement.data.id).status, 'confirmed');
  assert.equal((await request('/study-plans/proposals', 'POST', { replacementForId: firstPlan.data.id, windowStart: window.windowStart, windowEnd: window.windowEnd, timezone: 'UTC' }, mahi)).status, 404);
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
test('browser push subscription is configured, encrypted, and scoped to its account', async () => {
  const initial = await request('/notifications/push/status', 'GET', undefined, chavi);
  assert.equal(initial.data.configured, true);
  assert.equal(initial.data.subscribed, false);
  const subscription = { endpoint: 'https://push.example.test/subscription/one', keys: { p256dh: 'A'.repeat(80), auth: 'B'.repeat(24) } };
  assert.equal((await request('/notifications/push/subscriptions', 'POST', subscription, chavi)).status, 201);
  assert.equal((await request('/notifications/push/status', 'GET', undefined, chavi)).data.subscribed, true);
  assert.equal((await request('/notifications/push/status', 'GET', undefined, mahi)).data.subscribed, false);
  const stored = await database.webPushSubscription.findUnique({ where: { endpoint: subscription.endpoint } });
  assert.ok(stored);
  assert.equal(stored.keysEncrypted.includes(subscription.keys.auth), false);
  assert.equal((await request('/notifications/push/subscriptions', 'DELETE', { endpoint: subscription.endpoint }, mahi)).status, 404);
  assert.equal((await request('/notifications/push/subscriptions', 'DELETE', { endpoint: subscription.endpoint }, chavi)).status, 204);
  assert.equal((await request('/notifications/push/status', 'GET', undefined, chavi)).data.subscribed, false);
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

test('Vercel HTTP server handles prefixed routes without opening its own listener', async () => {
  const { default: vercelServer, io: vercelIo } = await import('../../api/server.ts');
  await new Promise<void>(resolve => vercelServer.listen(0, '127.0.0.1', resolve));
  try {
    const address = vercelServer.address();
    assert.ok(address && typeof address !== 'string');
    const origin = `http://127.0.0.1:${address.port}`;
    const health = await fetch(`${origin}/api/server/api/health`);
    assert.equal(health.status, 200);
    assert.equal((await health.json()).database, 'connected');
    const unauthorized = await fetch(`${origin}/api/server/api/v1/auth/me`);
    assert.equal(unauthorized.status, 401);
  } finally {
    await new Promise<void>(resolve => vercelIo.close(() => resolve()));
  }
});


test('profile preferences persist safely, reject invalid input and stay account scoped', async () => {
  const defaults = await request('/profile');
  assert.equal(defaults.status, 200);
  assert.equal(defaults.data.dailyStudyMinutes, 120);
  assert.equal(defaults.data.passwordHash, undefined);
  assert.equal((await request('/profile', 'GET', undefined, '')).status, 401);
  const data = { name: 'Mahi Updated', timezone: 'Asia/Kolkata', dailyStudyMinutes: 60, sessionMinutes: 30, studyStart: '18:00', studyEnd: '21:00', studyDays: [1, 3, 5] };
  assert.equal((await request('/profile', 'PUT', { ...data, timezone: 'Invalid/Place' })).status, 400);
  assert.equal((await request('/profile', 'PUT', { ...data, studyDays: [] })).status, 400);
  assert.equal((await request('/profile', 'PUT', { ...data, studyStart: '23:00' })).status, 400);
  assert.equal((await request('/profile', 'PUT', { ...data, sessionMinutes: 90 })).status, 400);
  assert.equal((await request('/profile', 'PUT', { ...data, email: 'changed@example.com' })).status, 400);
  assert.equal((await request('/profile', 'PUT', { ...data, userId: 'another-user' })).status, 400);
  const saved = await request('/profile', 'PUT', data);
  assert.equal(saved.status, 200);
  assert.equal(saved.data.name, data.name);
  assert.deepEqual((await request('/profile')).data.studyDays, [1, 3, 5]);
  assert.equal((await request('/auth/me')).data.name, data.name);
  assert.equal((await request('/profile', 'GET', undefined, chavi)).data.name, 'Chavi Makana');
  assert.equal((await request('/profile', 'GET', undefined, chavi)).data.dailyStudyMinutes, 120);
});

test('task plans and schedules honor saved budget, days, hours and session length', async () => {
  const profile = (await request('/profile')).data;
  const dueAt = new Date(Date.now() + 12 * 86400000).toISOString();
  const assignment = await request('/assignments', 'POST', { title: 'Preference planning check', subject: 'Preferences', dueAt, estimatedMinutes: 120 });
  assert.equal(assignment.status, 201);
  const proposed = await request('/plans', 'POST', {});
  assert.equal(proposed.status, 201);
  assert.equal(proposed.data.tasks.reduce((n: number, t: { minutes: number }) => n + t.minutes, 0), 60);
  assert.ok(proposed.data.tasks.every((t: { minutes: number }) => t.minutes <= 30));
  const saved = await request(`/plans/${proposed.data.id}/confirm`, 'POST');
  assert.equal(saved.status, 200);
  const schedule = await request('/study-plans/proposals', 'POST', { taskIds: saved.data.tasks.map((t: { id: string }) => t.id), windowStart: new Date(Date.now() + 86400000).toISOString(), windowEnd: new Date(Date.now() + 10 * 86400000).toISOString(), timezone: profile.timezone });
  assert.equal(schedule.status, 201);
  assert.ok(schedule.data.sessions.length > 0);
  for (const session of schedule.data.sessions) {
    const start = new Date(session.startsAt), end = new Date(session.endsAt);
    const weekday = new Intl.DateTimeFormat('en', { timeZone: profile.timezone, weekday: 'short' }).format(start);
    assert.ok(['Mon', 'Wed', 'Fri'].includes(weekday));
    const clock = (d: Date) => new Intl.DateTimeFormat('en-GB', { timeZone: profile.timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
    assert.ok(clock(start) >= '18:00' && clock(end) <= '21:00');
    assert.ok((end.getTime() - start.getTime()) / 60000 <= 30);
  }
  const { name, timezone, dailyStudyMinutes, sessionMinutes, studyDays } = profile;
  assert.equal((await request('/profile', 'PUT', { name, timezone, dailyStudyMinutes, sessionMinutes, studyDays, studyStart: '08:00', studyEnd: '09:00' })).status, 200);
  assert.equal((await request(`/study-plans/${schedule.data.id}/confirm`, 'POST')).status, 409);
});


test('Google connection reports readiness and creates an account-scoped OAuth URL without exposing credentials', async () => {
  const status = await request('/integrations/google/status');
  assert.equal(status.status, 200);
  assert.equal(status.data.configured, true);
  assert.equal(status.data.connected, false);
  assert.equal(status.data.accessTokenEncrypted, undefined);
  const connected = await request('/integrations/google/connect', 'POST');
  assert.equal(connected.status, 200);
  const url = new URL(connected.data.url);
  assert.equal(url.origin, 'https://accounts.google.com');
  assert.equal(url.searchParams.get('client_id'), 'google-test-client');
  assert.equal(url.searchParams.get('client_secret'), null);
  assert.equal(url.searchParams.get('access_type'), 'offline');
  assert.match(url.searchParams.get('scope') ?? '', /calendar.events/);
  const callback = await fetch(`${base}/integrations/google/callback?error=access_denied`, { redirect: 'manual' });
  assert.equal(callback.status, 302);
  const destination = new URL(callback.headers.get('location')!);
  assert.equal(destination.searchParams.get('page'), 'Calendar');
  assert.equal(destination.searchParams.get('google_calendar'), 'error');
});


test('n8n automation requires its own secret and POST; repeated runs deduplicate reminders', async () => {
  const url = `${new URL(base).origin}/api/automations/n8n/reminders`;
  const secret = 'n8n-dedicated-reminder-test-secret-at-least-32-characters';
  process.env.N8N_REMINDER_SECRET = secret;
  assert.equal((await fetch(url, { method: 'POST' })).status, 401);
  assert.equal((await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${mahi}` } })).status, 401);
  assert.equal((await fetch(url, { method: 'POST', headers: { Authorization: 'Bearer incorrect' } })).status, 401);
  const get = await fetch(url, { headers: { Authorization: `Bearer ${secret}` } });
  assert.equal(get.status, 405);
  assert.equal(get.headers.get('allow'), 'POST');
  const userId = (await request('/auth/me')).data.id;
  const assignment = await database.assignment.create({ data: { userId, title: 'n8n reminder integration check', subject: 'Automation', dueAt: new Date(Date.now() + 3600000), estimatedMinutes: 30, priority: 'high' } });
  const run = async () => {
    const response = await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${secret}` } });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    return response.json();
  };
  const first = await run();
  assert.equal(first.ok, true); assert.equal(first.source, 'n8n');
  assert.ok(first.created >= 1);
  assert.equal(first.userId, undefined);
  const second = await run();
  assert.equal(second.created, 0); assert.ok(second.skipped >= 1);
  assert.equal(await database.notification.count({ where: { userId, dedupeKey: `assignment:${assignment.id}` } }), 1);
  delete process.env.N8N_REMINDER_SECRET;
  assert.equal((await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${secret}` } })).status, 401);
});


test('Gemini advice excludes Calendar-derived assistant history from provider context', async () => {
  const { env } = await import('../src/config/env.ts');
  const savedProvider = env.AI_PROVIDER, savedKey = env.GEMINI_API_KEY;
  const originalFetch = globalThis.fetch;
  const userId = (await request('/auth/me')).data.id;
  const privateTitle = 'PRIVATE_IMPORTED_CALENDAR_TITLE_NOT_FOR_GEMINI';
  await database.chatMessage.create({ data: { userId, role: 'assistant', mode: 'rules', content: `Saved calendar conflict: ${privateTitle}` } });
  let providerBody = '';
  try {
    env.AI_PROVIDER = 'gemini'; env.GEMINI_API_KEY = 'isolated-provider-test-key';
    globalThis.fetch = async (input, init) => {
      if (String(input).startsWith('https://generativelanguage.googleapis.com/')) {
        providerBody = String(init?.body ?? '');
        return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Use short focused study intervals.' }] } }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return originalFetch(input, init);
    };
    const response = await request('/chat', 'POST', { message: 'Give me one concise study tip.' });
    assert.equal(response.status, 200); assert.equal(response.data.mode, 'gemini');
    assert.ok(providerBody.includes('Give me one concise study tip.'));
    assert.equal(providerBody.includes(privateTitle), false);
    assert.equal(providerBody.includes('isolated-provider-test-key'), false);
  } finally {
    globalThis.fetch = originalFetch; env.AI_PROVIDER = savedProvider; env.GEMINI_API_KEY = savedKey;
  }
});
