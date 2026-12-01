// A constrained explicit-command router. No arbitrary model text can execute writes.
export function routeIntent(message: string) {
  const plan = /\b(plan my|(?:make|create|build|generate|propose) (?:me )?(?:a |my )?(?:study |task )?plan|break down my|schedule my)\b/i.test(message);
  const time = message.match(/\b(\d+(?:\.\d+)?)\s*(hours?|hrs?|minutes?|mins?)\b/i);
  const budget = time ? Math.round(Number(time[1]) * (/^h/i.test(time[2]) ? 60 : 1)) : 120;
  const lower = message.toLowerCase();
  const intent = plan ? 'plan' as const
    : /\b(conflicts?|overlaps?|double[- ]booked|clashes?)\b/.test(lower) ? 'conflict' as const
    : /\b(remind(?:er)?|what(?:'s| is) due|what (?:are )?deadlines?|upcoming deadline|deadlines? (?:are due )?(?:this|next) week)\b/.test(lower) ? 'reminder' as const
    : /\b(when can i study|find (?:me )?(?:free|study) time|free time|available to study|fit (?:this|these) in)\b/.test(lower) ? 'scheduling' as const
    : 'advice' as const;
  return { intent, availableMinutes: Math.min(480, Math.max(30, budget)) };
}
