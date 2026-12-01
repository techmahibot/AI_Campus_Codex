import { app } from './app.ts';
import { db } from './config/db.ts';
import { env } from './config/env.ts';
const server = app.listen(env.PORT, '127.0.0.1', () => console.log(`CampusPilot API: http://localhost:${env.PORT}`));
async function stop() { server.close(); await db.$disconnect(); }
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
