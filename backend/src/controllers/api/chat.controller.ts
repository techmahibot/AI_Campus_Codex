import type { Request, Response } from 'express';
import { db } from '../../config/db.ts';
import { chatInput } from '../../validators/academic.ts';
import { runAssistant } from '../../agents/orchestrator.agent.ts';
export async function history(req: Request, res: Response) {
  const messages = await db.chatMessage.findMany({ where: { userId: req.userId! }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 40 });
  res.json(messages.reverse());
}
export async function chat(req: Request, res: Response) {
  const { message } = chatInput.parse(req.body);
  const result = await runAssistant(req.userId!, message);
  await db.chatMessage.createMany({ data: [{ userId: req.userId!, role: 'user', content: message, mode: result.mode }, { userId: req.userId!, role: 'assistant', content: result.reply, mode: result.mode }] });
  res.json(result);
}
