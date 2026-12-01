import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPlan, priorityScore, type PlanSource } from '../src/algorithms/priority.ts';
const now = new Date('2026-12-01T00:00:00Z');
const source = (id: string, dueAt: string, minutes: number): PlanSource => ({ id, title: id, subject: 'CS', dueAt, minutes, priority: 'medium', kind: 'assignment' });
test('overdue deadlines rank above a later high-priority deadline', () => {
  assert.ok(priorityScore({ dueAt: '2026-11-30T00:00:00Z', priority: 'low' }, now) > priorityScore({ dueAt: '2026-12-10T00:00:00Z', priority: 'high' }, now));
});
test('plan respects budget, excludes past deadlines and rotates between sources', () => {
  const tasks = buildPlan([source('past', '2026-11-30T00:00:00Z', 90), source('next', '2026-12-02T00:00:00Z', 90), source('later', '2026-12-03T00:00:00Z', 90)], 120, now);
  assert.equal(tasks.reduce((sum, t) => sum + t.minutes, 0), 120);
  assert.equal(tasks.some(t => t.sourceId === 'past'), false);
  assert.deepEqual(tasks.map(t => t.sourceId), ['next', 'later', 'next']);
  assert.ok(tasks.every(t => t.minutes >= 15 && t.minutes <= 45));
});
test('planning cannot invent work beyond the estimated effort', () => {
  const tasks = buildPlan([source('short', '2026-12-02T00:00:00Z', 30)], 240, now);
  assert.equal(tasks.reduce((sum, t) => sum + t.minutes, 0), 30);
});

import { routeIntent } from '../src/algorithms/intent.ts';
test('explicit plan commands route safely with bounded time budgets', () => {
  assert.deepEqual(routeIntent('Plan my studies for 1.5 hours'), { intent: 'plan', availableMinutes: 90 });
  assert.equal(routeIntent('What should I focus on?').intent, 'advice');
  assert.equal(routeIntent('Make a study plan for 900 hours').availableMinutes, 480);
});
test('scheduling, conflict, and reminder questions use deterministic specialist routes', () => {
  assert.equal(routeIntent('When can I study this week?').intent, 'scheduling');
  assert.equal(routeIntent('Do I have any calendar conflicts?').intent, 'conflict');
  assert.equal(routeIntent('What deadlines are due this week?').intent, 'reminder');
});
