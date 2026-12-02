import type { IncomingMessage, ServerResponse } from 'node:http';
import { validCronAuthorization } from '../config/cron-auth.ts';
import { generateReminders } from './reminders.ts';

// Dedicated machine credential: n8n does not receive database access or user tokens.
export async function n8nReminders(req: IncomingMessage, res: ServerResponse) {
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST'); res.statusCode = 405;
    res.end(JSON.stringify({ error: 'Method not allowed.' })); return;
  }
  if (!validCronAuthorization(req.headers.authorization, process.env.N8N_REMINDER_SECRET)) {
    res.statusCode = 401; res.end(JSON.stringify({ error: 'Unauthorized.' })); return;
  }
  try {
    const result = await generateReminders();
    res.end(JSON.stringify({ ok: true, source: 'n8n', ...result, executedAt: new Date().toISOString() }));
  } catch {
    console.error('n8n reminder run failed. Check the database and notification configuration.');
    res.statusCode = 500; res.end(JSON.stringify({ error: 'Reminder generation failed.' }));
  }
}
