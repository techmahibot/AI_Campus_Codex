import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import * as webpush from 'web-push';
import { db } from '../config/db.ts';
import { env } from '../config/env.ts';

const configured = !!(env.PUSH_VAPID_PUBLIC_KEY && env.PUSH_VAPID_PRIVATE_KEY && env.PUSH_SUBSCRIPTION_ENCRYPTION_KEY.length >= 32);
if (configured) webpush.setVapidDetails(env.PUSH_VAPID_SUBJECT, env.PUSH_VAPID_PUBLIC_KEY, env.PUSH_VAPID_PRIVATE_KEY);

function encryptionKey() { return createHash('sha256').update(env.PUSH_SUBSCRIPTION_ENCRYPTION_KEY).digest(); }
export function encryptSubscriptionKeys(keys: { p256dh: string; auth: string }) {
  const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(keys), 'utf8'), cipher.final()]);
  return `${iv.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}.${data.toString('base64url')}`;
}
function decryptSubscriptionKeys(sealed: string) {
  const [iv, tag, data] = sealed.split('.');
  const decipher = createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return JSON.parse(Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8')) as { p256dh: string; auth: string };
}
export const webPushStatus = () => ({ configured, publicKey: configured ? env.PUSH_VAPID_PUBLIC_KEY : null });

export async function sendWebPush(userId: string, notification: { id: string; title: string; body: string; kind: string }) {
  if (!configured) return;
  const subscriptions = await db.webPushSubscription.findMany({ where: { userId } });
  await Promise.all(subscriptions.map(async subscription => {
    try {
      await webpush.sendNotification({ endpoint: subscription.endpoint, keys: decryptSubscriptionKeys(subscription.keysEncrypted) }, JSON.stringify({ ...notification, url: '/?page=Notifications' }));
    } catch (error) {
      const statusCode = (error as { statusCode?: number }).statusCode;
      if (statusCode === 404 || statusCode === 410) {
        await db.webPushSubscription.deleteMany({ where: { id: subscription.id, userId } });
      } else {
        console.warn('Browser push delivery failed:', statusCode ?? 'network error');
      }
    }
  }));
}
