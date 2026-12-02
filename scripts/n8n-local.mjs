import { spawnSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
const base = process.env.CAMPUSPILOT_N8N_HOME || path.join(root, '.data', 'n8n');
const runtime = path.join(base, 'runtime');
const node = path.join(runtime, 'node_modules', 'node', 'bin', process.platform === 'win32' ? 'node.exe' : 'node');
const cli = path.join(runtime, 'node_modules', 'n8n', 'bin', 'n8n');
const action = process.argv[2] || 'start';
const env = { ...process.env, npm_config_cache: path.join(base, 'npm-cache') };
function run(command, args, extra = {}) {
  const result = spawnSync(command, args, { cwd: root, env: { ...env, ...extra }, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
if (action === 'install') {
  mkdirSync(runtime, { recursive: true });
  run('npm', ['install', '--prefix', runtime, '--no-audit', '--no-fund', 'node@24.13.0']);
  // Run npm itself with the supported LTS runtime, including native dependency scripts.
  const npmCli = process.env.npm_execpath;
  if (!npmCli) throw new Error('Run through npm run n8n:install so npm_execpath is available.');
  run(node, [realpathSync(npmCli), 'install', '--prefix', runtime, '--no-audit', '--no-fund', 'n8n@2.49.9'], { PATH: `${path.dirname(node)}${path.delimiter}${env.PATH || ''}` });
  process.exit(0);
}
if (!existsSync(cli) || !existsSync(node)) throw new Error('Run npm run n8n:install first.');
mkdirSync(path.join(base, 'user'), { recursive: true });
// Use production defaults even when launched from a development shell.
const n8nEnv = { ...env, NODE_ENV: 'production', N8N_TEMPLATES_ENABLED: 'false', PATH: `${path.dirname(node)}${path.delimiter}${env.PATH || ''}`, N8N_USER_FOLDER: path.join(base, 'user'), N8N_HOST: 'localhost', N8N_LISTEN_ADDRESS: '127.0.0.1', N8N_PORT: '5678', N8N_PROTOCOL: 'http', N8N_EDITOR_BASE_URL: 'http://localhost:5678', GENERIC_TIMEZONE: 'Asia/Kolkata', TZ: 'Asia/Kolkata', N8N_DIAGNOSTICS_ENABLED: 'false', N8N_PERSONALIZATION_ENABLED: 'false', N8N_INSTANCE_AI_ENABLED: 'false', N8N_VERSION_NOTIFICATIONS_ENABLED: 'false' };
const workflow = path.join(root, 'n8n', 'workflows', 'campuspilot-reminders.json');
const commands = {
  import: ['import:workflow', `--input=${workflow}`],
  export: ['export:workflow', '--id=campusPilotReminders', `--output=${path.join(base, 'campuspilot-reminders-export.json')}`, '--pretty'],
  start: ['start'],
};
if (!commands[action]) throw new Error('Use install, start, import, or export.');
const child = spawn(node, [cli, ...commands[action]], { cwd: root, env: n8nEnv, stdio: 'inherit' });
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
child.on('error', error => { console.error(error.message); process.exitCode = 1; });
child.on('exit', code => { process.exitCode = code ?? 1; });
