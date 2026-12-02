import type { IncomingMessage, ServerResponse } from 'node:http';
import { validCronAuthorization } from '../backend/src/config/cron-auth.ts';
import { generateReminders } from '../backend/src/jobs/reminders.ts';

export default async function reminders(req: IncomingMessage, res: ServerResponse) {
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') { res.setHeader('Allow', 'GET'); res.statusCode = 405; res.end(JSON.stringify({ error: 'Method not allowed.' })); return; }
  if (!validCronAuthorization(req.headers.authorization, process.env.CRON_SECRET)) {
    res.statusCode = 401; res.end(JSON.stringify({ error: 'Unauthorized.' })); return;
  }
  try {
    await generateReminders();
    res.end(JSON.stringify({ ok: true }));
  } catch {
    console.error('Scheduled reminders failed. Check database and push configuration.');
    res.statusCode = 500; res.end(JSON.stringify({ error: 'Reminder generation failed.' }));
  }
}
