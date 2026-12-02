import { test } from 'node:test';
import assert from 'node:assert/strict';
import { platformOrigin } from '../src/config/public-origin.ts';
import { validCronAuthorization } from '../src/config/cron-auth.ts';

test('production uses the stable Vercel domain and preview uses its isolated URL', () => {
  const platform = { VERCEL_ENV: 'production', VERCEL_PROJECT_PRODUCTION_URL: 'campuspilot.example', VERCEL_URL: 'campuspilot-preview.example' };
  assert.equal(platformOrigin(platform), 'https://campuspilot.example');
  assert.equal(platformOrigin({ ...platform, VERCEL_ENV: 'preview' }), 'https://campuspilot-preview.example');
  assert.equal(platformOrigin({ RENDER_EXTERNAL_URL: 'https://campuspilot.onrender.com' }), 'https://campuspilot.onrender.com');
  assert.equal(platformOrigin({}), 'http://localhost:5173');
});
test('scheduled jobs reject missing, short and mismatched secrets', () => {
  const secret = 'a'.repeat(48);
  assert.equal(validCronAuthorization(`Bearer ${secret}`, secret), true);
  assert.equal(validCronAuthorization(undefined, secret), false);
  assert.equal(validCronAuthorization(`Bearer ${secret}`, undefined), false);
  assert.equal(validCronAuthorization('Bearer short', 'short'), false);
  assert.equal(validCronAuthorization(`Bearer ${'b'.repeat(48)}`, secret), false);
  assert.equal(validCronAuthorization(`Bearer ${secret}extra`, secret), false);
});
