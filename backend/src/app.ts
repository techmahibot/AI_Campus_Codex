import express from 'express';
import routes from './routes/index.ts';
import { db } from './config/db.ts';
import { env } from './config/env.ts';
import { errorHandler } from './middleware/errors.ts';
export const app = express();
app.disable('x-powered-by');
app.use((_req, res, next) => { res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Cache-Control', 'no-store'); next(); });
app.use(express.json({ limit: '64kb' }));
app.get('/api/health', async (_req, res) => {
  try { await db.$queryRaw`SELECT 1`; res.json({ status: 'ok', database: 'connected', ai: env.AI_PROVIDER }); }
  catch { res.status(503).json({ status: 'unavailable', database: 'disconnected', ai: env.AI_PROVIDER }); }
});
app.use('/api/v1', routes);
app.use((_req, res) => { res.status(404).json({ error: 'Route not found.' }); });
app.use(errorHandler);
