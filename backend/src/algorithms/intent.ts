// A constrained explicit-command router. No arbitrary model text can execute writes.
export function routeIntent(message: string) {
  const plan = /\b(plan my|(?:make|create|build|generate|propose) (?:me )?(?:a |my )?(?:study |task )?plan|break down my|schedule my)\b/i.test(message);
  const time = message.match(/\b(\d+(?:\.\d+)?)\s*(hours?|hrs?|minutes?|mins?)\b/i);
  const budget = time ? Math.round(Number(time[1]) * (/^h/i.test(time[2]) ? 60 : 1)) : 120;
  return { intent: plan ? 'plan' as const : 'advice' as const, availableMinutes: Math.min(480, Math.max(30, budget)) };
}
