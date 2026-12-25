import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, basename } from 'node:path';
import { run, fakeAgent, SESSION } from './helpers.js';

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
