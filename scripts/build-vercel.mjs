import { spawnSync } from 'node:child_process';
function run(args, extra = {}) {
  const result = spawnSync('npm', args, { stdio: 'inherit', env: { ...process.env, ...extra } });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
if (!process.env.DATABASE_URL || /(?:localhost|127\.0\.0\.1):\d+/.test(process.env.DATABASE_URL)) {
  console.error('Set DATABASE_URL to a hosted PostgreSQL connection in Vercel before building.');
  process.exit(1);
}
run(['run', 'db:generate']);
run(['run', 'build'], { VITE_SOCKET_PATH: '/api/server/socket.io' });
// Previews must use their own migrated database and must never mutate the production schema.
if (process.env.VERCEL_ENV === 'production') run(['run', 'db:migrate', '-w', 'backend']);
