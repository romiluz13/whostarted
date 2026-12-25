import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, chmodSync, rmSync, existsSync, readFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const BIN = join(dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'whostarted.js');
export const SESSION = '11111111-2222-4333-8444-555555555555';
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function cleanEnv(extra = {}) {
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: process.env.TMPDIR };
  return { ...env, ...extra };
}

export function run(args, options = {}) {
  return spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8', timeout: 30000, env: cleanEnv(), ...options });
}

export const alive = (pid) => {
  try { process.kill(pid, 0); return true; } catch { return false; }
};

export async function until(check, ms = 8000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const value = check();
    if (value) return value;
    await sleep(50);
  }
  throw new Error('timed out waiting for a throwaway process');
}

// A throwaway stand-in named "claude" that leaves the same marks Claude Code leaves,
// then starts `command` through a shell that exits at once.
export async function fakeAgent(t, command, { lives = true, marks = {} } = {}) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'whostarted-test-')));
  const pidFile = join(dir, 'child.pid');
  const agent = join(dir, 'claude');
  const child = command ?? `"${process.execPath}" -e "setTimeout(()=>{},60000)"`;
  writeFileSync(agent, `#!/usr/bin/env node
const { spawn } = require('node:child_process');
const env = { ...process.env, CLAUDECODE: '1', CLAUDE_PID: String(process.pid), CLAUDE_CODE_SESSION_ID: '${SESSION}', HC_TERMINAL_ID: 't999', ...${JSON.stringify(marks)} };
spawn('/bin/sh', ['-c', ${JSON.stringify(`${child} >/dev/null 2>&1 & echo $! > "${pidFile}"`)}], { env, cwd: ${JSON.stringify(dir)}, stdio: 'ignore' })
  .on('exit', () => { ${lives ? 'setTimeout(() => {}, 60000)' : 'process.exit(0)'} });
`);
  chmodSync(agent, 0o755);
  const proc = spawn(agent, [], { env: cleanEnv(), stdio: 'ignore', detached: true });
  const pids = [proc.pid];
  t.after(() => {
    for (const pid of pids) if (alive(pid)) process.kill(pid, 'SIGKILL');
    rmSync(dir, { recursive: true, force: true });
  });
  const pid = Number(await until(() => existsSync(pidFile) && readFileSync(pidFile, 'utf8').trim()));
  pids.push(pid);
  await until(() => spawnSync('ps', ['-o', 'ppid=,comm=', '-p', String(pid)], { encoding: 'utf8' }).stdout.trim().match(/^1\s+(?!.*\/?sh$)/));
  if (!lives) await until(() => !alive(proc.pid));
  return { dir, pid, agentPid: proc.pid };
}
