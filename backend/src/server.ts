import { app } from './app.ts';
import { db } from './config/db.ts';
import { env } from './config/env.ts';
import { startReminderJob } from './jobs/reminders.ts';
import { createServer } from 'node:http';
import { attachAuthenticatedSockets } from './realtime/socket.ts';
const server = createServer(app);
const allowedOrigins = [env.WEB_ORIGIN, ...(env.NODE_ENV === 'development' ? [env.WEB_ORIGIN.replace('localhost', '127.0.0.1'), env.WEB_ORIGIN.replace('127.0.0.1', 'localhost')] : [])];
const io = attachAuthenticatedSockets(server, allowedOrigins, env.JWT_SECRET);
server.listen(env.PORT, env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1', () => console.log(`CampusPilot API: http://localhost:${env.PORT}`));
const stopReminders = startReminderJob(io);
async function stop() { stopReminders(); await new Promise<void>(resolve => io.close(() => resolve())); await db.$disconnect(); }
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
