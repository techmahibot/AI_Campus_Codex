import { z } from 'zod';
import { platformOrigin } from './public-origin.ts';
const publicOrigin = platformOrigin(process.env);
export const env = z.object({
  DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(32),
  PORT: z.coerce.number().int().positive().default(4000),
  WEB_ORIGIN: z.string().url().default(publicOrigin),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  AI_PROVIDER: z.enum(['none', 'gemini', 'ollama']).default('none'),
  GEMINI_API_KEY: z.string().default(''),
  GEMINI_MODEL: z.string().default('gemini-3.5-flash-lite'),
  OLLAMA_URL: z.string().url().default('http://127.0.0.1:11434'),
  OLLAMA_MODEL: z.string().default('qwen2.5:3b'),
  GOOGLE_CLIENT_ID: z.string().default(''),
  GOOGLE_CLIENT_SECRET: z.string().default(''),
  GOOGLE_REDIRECT_URI: z.string().url().default(`${process.env.RENDER_EXTERNAL_URL || process.env.VERCEL_URL ? publicOrigin : 'http://localhost:4000'}/api/v1/integrations/google/callback`),
  GOOGLE_TOKEN_ENCRYPTION_KEY: z.string().default(''),
  PUSH_VAPID_PUBLIC_KEY: z.string().default(''),
  PUSH_VAPID_PRIVATE_KEY: z.string().default(''),
  PUSH_SUBSCRIPTION_ENCRYPTION_KEY: z.string().default(''),
  PUSH_VAPID_SUBJECT: z.string().default('mailto:campuspilot@example.com'),
}).parse(process.env);
