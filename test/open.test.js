import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, copyFileSync, constants, rmSync, existsSync, readFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { run, alive, until, cleanEnv, SESSION } from './helpers.js';

test('names the starter of a Mac app launched with open', async (t) => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'whostarted-app-')));
  const bin = join(dir, 'Throwaway.app', 'Contents', 'MacOS');
  const pidFile = join(dir, 'pid');
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, '..', 'Info.plist'), `<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>Throwaway</string><key>CFBundleIdentifier</key><string>dev.whostarted.throwaway</string>
<key>LSUIElement</key><true/></dict></plist>`);
  copyFileSync(process.execPath, join(bin, 'Throwaway'), constants.COPYFILE_FICLONE);
  const agent = join(dir, 'claude');
  writeFileSync(agent, 'setTimeout(()=>{},60000)');
  const claude = spawn(process.execPath, [agent], { stdio: 'ignore', env: cleanEnv() });
  let pid;
  t.after(() => {
    claude.kill('SIGKILL');
    if (pid && alive(pid)) process.kill(pid, 'SIGKILL');
    rmSync(dir, { recursive: true, force: true });
  });
  await until(() => alive(claude.pid));
  const env = cleanEnv({ CLAUDECODE: '1', CLAUDE_PID: String(claude.pid), CLAUDE_CODE_SESSION_ID: SESSION, HC_TERMINAL_ID: 't999', PWD: dir });
  const code = `require('fs').writeFileSync(${JSON.stringify(pidFile)}, String(process.pid)); setTimeout(()=>{},60000)`;
  const opened = spawnSync('/usr/bin/open', ['-g', '-n', join(dir, 'Throwaway.app'), '--args', '-e', code], { env, encoding: 'utf8' });
  assert.equal(opened.status, 0, opened.stderr);
  pid = Number(await until(() => existsSync(pidFile) && readFileSync(pidFile, 'utf8').trim(), 20000));

  const [found] = JSON.parse(run([String(pid), '--json']).stdout).processes;
  assert.deepEqual(found.agent, { name: 'claude', pid: claude.pid, session: SESSION, evidence: 'mark', status: 'running' });
  assert.deepEqual(found.pane, { kind: 'herdr-core', id: 't999' });
  assert.equal(found.name, 'Throwaway');
  assert.equal(found.startFolder, dir);
});
