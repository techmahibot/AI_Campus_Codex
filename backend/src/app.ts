import express from 'express';
import routes from './routes/index.ts';
import { db } from './config/db.ts';
import { env } from './config/env.ts';
import { errorHandler } from './middleware/errors.ts';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { n8nReminders } from './jobs/n8n-reminders.ts';
export const app = express();
app.disable('x-powered-by');
app.use((_req, res, next) => { res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Cache-Control', 'no-store'); next(); });
app.use(express.json({ limit: '64kb' }));
app.get('/api/health', async (_req, res) => {
  try { await db.$queryRaw`SELECT 1`; res.json({ status: 'ok', database: 'connected', ai: env.AI_PROVIDER }); }
  catch { res.status(503).json({ status: 'unavailable', database: 'disconnected', ai: env.AI_PROVIDER }); }
});
app.all('/api/automations/n8n/reminders', (req, res) => { void n8nReminders(req, res); });
app.use('/api/v1', routes);
const frontendDist = fileURLToPath(new URL('../../frontend/dist/', import.meta.url));
if (env.NODE_ENV === 'production' && existsSync(frontendDist)) {
  app.use(express.static(frontendDist, { index: false, immutable: true, maxAge: '1y' }));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    res.sendFile(fileURLToPath(new URL('../../frontend/dist/index.html', import.meta.url)));
  });
}
app.use((_req, res) => { res.status(404).json({ error: 'Route not found.' }); });
app.use(errorHandler);
