import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { run, alive, until, sleep, cleanEnv, BIN } from './helpers.js';
import { stop } from '../lib/stop.js';
import { readIdentity } from '../lib/snapshot.js';

const throwaway = (t) => {
  const child = spawn(process.execPath, ['-e', 'setTimeout(()=>{},60000)'], { stdio: 'ignore', env: cleanEnv() });
  t.after(() => child.kill('SIGKILL'));
  return child;
};

// expect gives the command a real terminal and types the answer.
const atTerminal = (pid, answer) => spawnSync('/usr/bin/expect', ['-c', `
  set timeout 20
  spawn -noecho {${process.execPath}} {${BIN}} stop ${pid}
  expect {Type yes to stop} { send -- "${answer}\\r" }
  expect eof
  exit [lindex [wait] 3]
`], { encoding: 'utf8', timeout: 30000, env: cleanEnv({ TERM: 'xterm' }) });

test('yes at a terminal stops that process and leaves its sibling running', async (t) => {
  const [target, sibling] = [throwaway(t), throwaway(t)];
  const result = atTerminal(target.pid, 'yes');
  assert.match(result.stdout, /asked to quit/i);
  assert.equal(result.status, 0, result.stdout);
  await until(() => target.signalCode);
  assert.equal(target.signalCode, 'SIGTERM');
  assert.equal(alive(sibling.pid), true);
});

test('the children of the stopped process are not signalled', async (t) => {
  const code = "const c=require('child_process').spawn(process.execPath,['-e','setTimeout(()=>{},60000)'],{stdio:'ignore'});console.log(c.pid);setTimeout(()=>{},60000)";
  const target = spawn(process.execPath, ['-e', code], { stdio: ['ignore', 'pipe', 'ignore'], env: cleanEnv() });
  const child = Number(await new Promise((resolve) => target.stdout.once('data', resolve)));
  t.after(() => { target.kill('SIGKILL'); if (alive(child)) process.kill(child, 'SIGKILL'); });
  atTerminal(target.pid, 'yes');
  await until(() => target.signalCode);
  await sleep(300);
  assert.equal(alive(child), true);
});

for (const answer of ['y', 'no', '', 'YES', 'yes please']) {
  test(`the answer "${answer}" stops nothing`, async (t) => {
    const target = throwaway(t);
    const result = atTerminal(target.pid, answer);
    assert.match(result.stdout, /nothing was stopped/i);
    await sleep(200);
    assert.equal(target.signalCode, null);
    assert.equal(alive(target.pid), true);
  });
}

test('without a terminal nothing is stopped, even with yes piped in', async (t) => {
  const target = throwaway(t);
  const result = run(['stop', String(target.pid)], { input: 'yes\n' });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /terminal/);
  await sleep(200);
  assert.equal(alive(target.pid), true);
});

const refuse = async (pid, overrides = {}) => {
  const sent = [];
  const lines = [];
  const code = await stop(pid, {
    interactive: true,
    ask: async () => 'yes',
    signal: (...args) => sent.push(args),
    say: (line) => lines.push(line),
    ...overrides,
  });
  assert.deepEqual(sent, [], `a signal was sent for ${pid}`);
  assert.notEqual(code, 0);
  return lines.join('\n');
};

for (const input of ['0', '-5', '1', '01', '12abc', 'node', '', undefined]) {
  test(`refuses ${JSON.stringify(input)} as a target`, async () => {
    assert.match(await refuse(input), /process id/);
  });
}

test('refuses itself, its parents, a process of another user and one that is gone', async () => {
  assert.match(await refuse(String(process.pid)), /itself/);
  assert.match(await refuse(String(process.ppid)), /itself/);
  const root = spawnSync('ps', ['-axo', 'pid=,uid='], { encoding: 'utf8' }).stdout.split('\n')
    .map((line) => line.trim().split(/\s+/)).find(([pid, uid]) => uid === '0' && Number(pid) > 1)[0];
  assert.match(await refuse(root), /another user/);
  assert.match(await refuse('999999'), /no process/i);
});

test('sends nothing when the process changed between the question and the answer', async (t) => {
  const target = throwaway(t);
  let reads = 0;
  const identity = async () => (reads++ === 0 ? 'first' : 'second');
  assert.match(await refuse(String(target.pid), { identity }), /changed/);
  assert.equal(reads, 2);
});

test('the identity of a process holds its start and full command', async (t) => {
  const start = (code) => {
    const child = spawn(process.execPath, ['-e', code], { stdio: 'ignore', env: cleanEnv() });
    t.after(() => child.kill('SIGKILL'));
    return child.pid;
  };
  const [one, two] = [start('setTimeout(()=>{},60001)'), start('setTimeout(()=>{},60002)')];
  await sleep(300);
  assert.equal(await readIdentity(one), await readIdentity(one));
  assert.notEqual(await readIdentity(one), await readIdentity(two));
  assert.match(await readIdentity(one), /\d\d:\d\d:\d\d \d{4} .*60001/);
});

test('with its output sent to a file it stops nothing', async (t) => {
  const target = throwaway(t);
  spawnSync('/usr/bin/expect', ['-c', `
    set timeout 15
    spawn -noecho /bin/sh -c {"${process.execPath}" "${BIN}" stop ${target.pid} > /dev/null}
    expect {terminal} { } timeout { }
    send -- "yes\\r"
    expect eof
  `], { encoding: 'utf8', timeout: 30000, env: cleanEnv({ TERM: 'xterm' }) });
  await sleep(200);
  assert.equal(target.signalCode, null);
});

test('a process that exits just before the signal is reported calmly', async (t) => {
  const target = throwaway(t);
  const lines = [];
  const code = await stop(String(target.pid), {
    interactive: true,
    ask: async () => 'yes',
    signal: () => { throw Object.assign(new Error('kill ESRCH'), { code: 'ESRCH' }); },
    say: (line) => lines.push(line),
  });
  assert.equal(code, 0);
  assert.match(lines.at(-1), /already exited/);
});
