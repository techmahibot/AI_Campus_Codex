import type { Request, Response } from 'express';
import { z } from 'zod';
import { db } from '../../config/db.ts';
import { HttpError } from '../../middleware/errors.ts';
import { encryptSubscriptionKeys, webPushStatus } from '../../services/web-push.ts';

const subscriptionInput = z.object({
  endpoint: z.string().url().max(2048),
  keys: z.object({ p256dh: z.string().min(16).max(512), auth: z.string().min(8).max(256) }).strict(),
}).strict();
const endpointInput = z.object({ endpoint: z.string().url().max(2048) }).strict();

export async function status(req: Request, res: Response) {
  const push = webPushStatus();
  const subscription = await db.webPushSubscription.findFirst({ where: { userId: req.userId! }, select: { id: true } });
  res.json({ ...push, subscribed: !!subscription });
}

export async function subscribe(req: Request, res: Response) {
  const push = webPushStatus();
  if (!push.configured) throw new HttpError(503, 'Browser notifications are not configured on this server.');
  const input = subscriptionInput.parse(req.body);
  const record = await db.webPushSubscription.upsert({
    where: { endpoint: input.endpoint },
    create: { userId: req.userId!, endpoint: input.endpoint, keysEncrypted: encryptSubscriptionKeys(input.keys) },
    update: { userId: req.userId!, keysEncrypted: encryptSubscriptionKeys(input.keys) },
    select: { id: true },
  });
  res.status(201).json({ subscribed: true, id: record.id });
}

export async function unsubscribe(req: Request, res: Response) {
  const input = endpointInput.parse(req.body);
  const removed = await db.webPushSubscription.deleteMany({ where: { userId: req.userId!, endpoint: input.endpoint } });
  if (!removed.count) throw new HttpError(404, 'Browser notification subscription not found.');
  res.status(204).end();
}
