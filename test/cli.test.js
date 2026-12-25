import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdtempSync, symlinkSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, basename } from 'node:path';
import { spawnSync } from 'node:child_process';
import { run, until, fakeAgent, cleanEnv, SESSION, BIN } from './helpers.js';

test('the plain command lists processes with their starters and stops nothing', async (t) => {
  const { pid } = await fakeAgent(t);
  const result = run(['--limit', '5000']);
  assert.equal(result.status, 0, result.stderr);
  const row = result.stdout.split('\n').find((line) => line.includes(` ${pid} `));
  assert.match(row, /claude/);
  assert.match(row, /t999/);
  assert.doesNotThrow(() => process.kill(pid, 0));
});

test('explaining a pid says who, where and how we know, without other environment values', async (t) => {
  const { pid, dir } = await fakeAgent(t, undefined, { lives: false, marks: { MY_SECRET_TOKEN: 'hunter2secret' } });
  const result = run([String(pid)]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /started from\s+claude/);
  assert.match(result.stdout, new RegExp(SESSION));
  assert.match(result.stdout, /has exited/);
  assert.match(result.stdout, /inherited mark/);
  assert.ok(result.stdout.includes(basename(dir)));
  for (const args of [[String(pid)], [String(pid), '--json'], ['--leftovers', '--json']]) {
    assert.ok(!run(args).stdout.includes('hunter2secret'));
  }
});

test('leftovers shows the process of an exited agent and not the one of a live agent', async (t) => {
  const [gone, here] = await Promise.all([fakeAgent(t, undefined, { lives: false }), fakeAgent(t)]);
  const pids = JSON.parse(run(['--leftovers', '--json']).stdout).processes.map((process) => process.pid);
  assert.ok(pids.includes(gone.pid));
  assert.ok(!pids.includes(here.pid));
});

test('a name nothing matches, a bad option and help are clear', () => {
  const none = run(['no-such-process-name']);
  assert.equal(none.status, 1);
  assert.match(none.stderr, /no-such-process-name/);
  assert.equal(run(['--nope']).status, 2);
  const help = run(['--help']);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /whostarted stop/);
});

test('leftovers of a running process that is not one says so', () => {
  const result = run(['--leftovers', String(process.pid)]);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /No leftover matches/);
});

test('share explains a folder it cannot write to and takes no name', (t) => {
  const out = mkdtempSync(join(tmpdir(), 'whostarted-locked-'));
  chmodSync(out, 0o555);
  t.after(() => rmSync(out, { recursive: true, force: true }));
  const locked = run(['--share'], { cwd: out });
  assert.equal(locked.status, 1);
  assert.match(locked.stderr, /could not save/i);
  assert.doesNotMatch(locked.stderr, /\n\s+at /);
  assert.equal(run(['--share', 'blender'], { cwd: out }).status, 2);
});

test('the shared picture and line hold totals only', async (t) => {
  const { pid, dir } = await fakeAgent(t, undefined, { lives: false });
  const out = mkdtempSync(join(tmpdir(), 'whostarted-share-'));
  t.after(() => rmSync(out, { recursive: true, force: true }));
  const result = run(['--share'], { cwd: out });
  assert.equal(result.status, 0, result.stderr);
  const svg = readFileSync(join(out, 'whostarted-card.svg'), 'utf8');
  assert.match(svg, /left behind/);
  for (const secret of [String(pid), SESSION, SESSION.slice(0, 8), 't999', dir, basename(dir), process.env.HOME, basename(process.env.HOME)]) {
    assert.ok(!svg.includes(secret), `picture contains ${secret}`);
  }
  assert.equal(readFileSync(join(out, 'whostarted-card.png')).subarray(1, 4).toString(), 'PNG');
});

test('a name search run through npx does not find npx itself', () => {
  const word = `zz${process.pid}q`;
  const code = `process.title = 'npm exec whostarted ${word}';
    const { status, stderr } = require('child_process').spawnSync(process.execPath, [${JSON.stringify(BIN)}, '${word}'], { encoding: 'utf8' });
    process.stderr.write(stderr); process.exit(status);`;
  const result = spawnSync(process.execPath, ['-e', code], { encoding: 'utf8', timeout: 30000, env: cleanEnv() });
  assert.equal(result.status, 1, result.stdout);
  assert.ok(result.stderr.includes(`No running process matches "${word}"`), result.stderr);
});

test('words a program writes into its own title are not shown', async (t) => {
  for (const title of ['npm exec some-tool --token hunter2secret', '/opt/bin/tool --key /etc/hunter2secret']) {
    const { pid } = await fakeAgent(t, `"${process.execPath}" -e "process.title='${title}';setTimeout(()=>{},60000)"`);
    await until(() => spawnSync('ps', ['-o', 'comm=', '-p', String(pid)], { encoding: 'utf8' }).stdout.trim() === title);
    for (const args of [[String(pid)], [String(pid), '--json'], ['--limit', '5000']]) {
      const { status, stdout } = run(args);
      assert.equal(status, 0);
      assert.ok(stdout.includes(String(pid)));
      assert.ok(!/hunter2|--token|--key/.test(stdout), `${args} shows the title`);
    }
  }
});

test('share never writes over a file or through a link that is already there', (t) => {
  const out = mkdtempSync(join(tmpdir(), 'whostarted-taken-'));
  t.after(() => rmSync(out, { recursive: true, force: true }));
  writeFileSync(join(out, 'precious.txt'), 'keep');
  symlinkSync(join(out, 'precious.txt'), join(out, 'whostarted-card.svg'));
  assert.equal(run(['--share'], { cwd: out }).status, 0);
  assert.equal(readFileSync(join(out, 'precious.txt'), 'utf8'), 'keep');
  assert.ok(existsSync(join(out, 'whostarted-card-2.svg')));
});

test('an agent whose own prompt mentions whostarted is still found', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'whostarted-prompt-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const agent = join(dir, 'claude');
  writeFileSync(agent, `const { spawnSync } = require('child_process');
    const { stdout, stderr } = spawnSync(process.execPath, [${JSON.stringify(BIN)}, String(process.pid)], { encoding: 'utf8' });
    process.stdout.write(stdout + stderr);`);
  const result = spawnSync(process.execPath, [agent, 'please run whostarted now'], { encoding: 'utf8', timeout: 30000, env: cleanEnv() });
  assert.match(result.stdout, /^claude /);
});

test('leftovers says how many processes it is unsure about', async (t) => {
  await fakeAgent(t, undefined, { lives: false, marks: { CLAUDE_PID: '' } });
  assert.match(run(['--leftovers']).stdout, /\d+ more (is|are) unsure/);
});
