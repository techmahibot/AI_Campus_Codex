import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { parseEnv } from 'node:util';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const envPath = new URL('../backend/.env', import.meta.url);
try { await readFile(envPath); } catch {
  let example = await readFile(new URL('../backend/.env.example', import.meta.url), 'utf8');
  example = example.replace('postgresql://campus:campus_local_dev@localhost:5432/campuspilot?schema=public', 'postgresql://postgres:postgres@127.0.0.1:55432/postgres?schema=public&connection_limit=1');
  example = example.replace('replace-with-a-random-secret-of-at-least-32-characters', randomBytes(48).toString('hex'));
  await writeFile(envPath, example, { mode: 0o600, flag: 'wx' });
  console.log('Created backend/.env with a random local session secret.');
}
const config = { ...parseEnv(await readFile(envPath, 'utf8')), ...process.env };
let pg, socket;
const children = [];
let stopping = false;
async function cleanup(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill('SIGTERM');
  await Promise.all(children.map(child => child.exitCode !== null ? Promise.resolve() : new Promise(resolve => { child.once('exit', resolve); const timeout = setTimeout(() => { child.kill('SIGKILL'); resolve(); }, 3000); timeout.unref(); })));
  await socket?.stop();
  await pg?.close();
  process.exit(code);
}
process.on('SIGINT', () => void cleanup());
process.on('SIGTERM', () => void cleanup());
try {
  // The generated Prisma client is ignored by Git, so it can be stale after
  // pulling schema changes. Regenerate it before starting the API server.
  execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', 'db:generate', '-w', 'backend'], { cwd: root, stdio: 'inherit' });
  if (config.DATABASE_URL?.includes('127.0.0.1:55432/')) {
    await mkdir(new URL('../.data', import.meta.url), { recursive: true });
    pg = await PGlite.create(fileURLToPath(new URL('../.data/postgres', import.meta.url)));
    await pg.exec('CREATE TABLE IF NOT EXISTS "_CampusLocalMigration" (name TEXT PRIMARY KEY)');
    const migrations = new URL('../backend/prisma/migrations/', import.meta.url);
    for (const name of (await readdir(migrations)).sort()) {
      if (!/^\d/.test(name)) continue;
      const applied = await pg.query('SELECT name FROM "_CampusLocalMigration" WHERE name = $1', [name]);
      if (!applied.rows.length) {
        const sql = await readFile(new URL(`${name}/migration.sql`, migrations), 'utf8');
        await pg.transaction(async tx => { await tx.exec(sql); await tx.query('INSERT INTO "_CampusLocalMigration" (name) VALUES ($1)', [name]); });
      }
    }
    // Analytics and the initial workspace load issue several queries at once.
    // Keep this above Prisma's pool size so local requests do not get P1017.
    socket = new PGLiteSocketServer({ db: pg, host: '127.0.0.1', port: 55432, maxConnections: 10 });
    await socket.start();
    console.log('Local development database ready (data persists in .data/).');
  }
  const backend = spawn(process.execPath, ['--experimental-strip-types', 'src/server.ts'], { cwd: new URL('../backend/', import.meta.url), stdio: 'inherit', env: config });
  children.push(backend);
  const vite = spawn(process.execPath, [fileURLToPath(new URL('../frontend/node_modules/vite/bin/vite.js', import.meta.url))], { cwd: new URL('../frontend/', import.meta.url), stdio: 'inherit', env: config });
  children.push(vite);
  for (const child of children) {
    child.once('error', error => { console.error(error.message); void cleanup(1); });
    child.once('exit', code => { if (!stopping) void cleanup(code ?? 1); });
  }
  console.log('\nOpen http://localhost:5173 and create an account. Ctrl+C stops all services.\n');
} catch (error) { console.error(error.message); await cleanup(1); }
