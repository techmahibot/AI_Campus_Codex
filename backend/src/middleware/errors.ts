import type { RequestHandler, ErrorRequestHandler } from 'express';
import { ZodError } from 'zod';
export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}
export const asyncRoute = (handler: RequestHandler): RequestHandler => (req, res, next) => {
  Promise.resolve(handler(req, res, next)).catch(next);
};
export const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  if (error instanceof ZodError) { res.status(400).json({ error: error.issues.map(i => `${i.path.join('.')}: ${i.message}`).join('; ') }); return; }
  if (error instanceof HttpError) { res.status(error.status).json({ error: error.message }); return; }
  if (error?.code === 'P2034') { res.status(409).json({ error: 'Academic data changed concurrently. Please retry with a fresh plan.' }); return; }
  if (error?.code === 'P2002') { res.status(409).json({ error: 'This record already exists.' }); return; }
  if (error?.type === 'entity.too.large') { res.status(413).json({ error: 'Request is too large.' }); return; }
  if (error instanceof SyntaxError) { res.status(400).json({ error: 'Invalid JSON.' }); return; }
  console.error('Request failed:', error?.name, error?.code ?? 'unknown');
  res.status(500).json({ error: 'Unable to complete the request. Check that the database is available.' });
};
