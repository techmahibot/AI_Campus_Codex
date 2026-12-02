export type PriorityInput = { dueAt: Date | string; priority?: string; estimatedMinutes?: number };
export function priorityScore(item: PriorityInput, now = new Date()): number {
  const hours = (new Date(item.dueAt).getTime() - now.getTime()) / 3600000;
  const urgency = hours <= 0 ? 100 : hours <= 24 ? 85 : hours <= 72 ? 65 : hours <= 168 ? 40 : 15;
  return urgency + ({ high: 20, medium: 10, low: 0 }[item.priority ?? 'medium'] ?? 10);
}
export type PlanSource = { id: string; title: string; subject: string; dueAt: string; minutes: number; priority?: string; kind: 'assignment' | 'exam' };
export type PlannedTask = { title: string; subject: string; dueAt: string; minutes: number; sourceId: string; sourceKind: 'assignment' | 'exam' };
export function buildPlan(sources: PlanSource[], budget: number, now = new Date(), sessionMinutes = 45): PlannedTask[] {
  const sorted = sources.filter(s => new Date(s.dueAt).getTime() > now.getTime())
    .sort((a, b) => priorityScore(b, now) - priorityScore(a, now) || new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime());
  const tasks: PlannedTask[] = [];
  let remaining = budget;
  // Give each deadline a first session before allocating more time to one item.
  const work = sorted.map(s => ({ ...s, left: s.minutes, session: 1 }));
  while (remaining >= 15 && work.some(s => s.left >= 15)) {
    for (const source of work) {
      if (remaining < 15) break;
      if (source.left < 15) continue;
      const minutes = Math.min(sessionMinutes, source.left, remaining);
      tasks.push({ title: `${source.kind === 'exam' ? 'Revise' : 'Work on'} ${source.title} · session ${source.session++}`, subject: source.subject, dueAt: source.dueAt, minutes, sourceId: source.id, sourceKind: source.kind });
      remaining -= minutes;
      source.left -= minutes;
    }
  }
  return tasks;
}
