import { createServer, type IncomingMessage } from 'node:http';
import { app } from '../backend/src/app.ts';
import { env } from '../backend/src/config/env.ts';
import { attachAuthenticatedSockets } from '../backend/src/realtime/socket.ts';

// Vercel owns the listener and invocation lifecycle. Do not call listen() or run interval jobs here.
const server = createServer(app);
export const io = attachAuthenticatedSockets(server, [env.WEB_ORIGIN], env.JWT_SECRET);
function normalizeFunctionPrefix(req: IncomingMessage) {
  // Direct /api/server/* URLs and rewritten /api/* URLs both reach the existing Express routes.
  if (req.url?.startsWith('/api/server/')) req.url = req.url.slice('/api/server'.length);
}
server.prependListener('request', normalizeFunctionPrefix);
server.prependListener('upgrade', normalizeFunctionPrefix);
export default server;
