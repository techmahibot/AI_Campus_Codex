import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';

export function attachAuthenticatedSockets(http: HttpServer, allowedOrigins: string[], secret: string) {
  const io = new Server(http, { cors: { origin: allowedOrigins } });
  io.use((socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      if (typeof token !== 'string') throw new Error('missing token');
      const payload = jwt.verify(token, secret, { algorithms: ['HS256'], issuer: 'campuspilot', audience: 'campuspilot-web' });
      if (typeof payload === 'string' || typeof payload.sub !== 'string') throw new Error('invalid subject');
      socket.data.userId = payload.sub;
      next();
    } catch { next(new Error('Unauthorized')); }
  });
  io.on('connection', socket => { socket.join(`user:${socket.data.userId}`); });
  return io;
}
