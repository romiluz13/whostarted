import { test } from 'node:test';
import assert from 'node:assert/strict';
import { attribute } from '../lib/attribute.js';
import { readMarks, parseTop } from '../lib/snapshot.js';

const S1 = '11111111-2222-4333-8444-555555555555';
const proc = (pid, ppid, comm, more = {}) => ({
  pid, ppid, pgid: pid, uid: 501, start: pid, comm, command: comm, marks: {}, cpu: 0, memoryKb: 1, ...more,
});
const claudeMarks = (pid, session = S1) => ({ CLAUDECODE: '1', CLAUDE_PID: String(pid), CLAUDE_CODE_SESSION_ID: session });
const find = (processes, pid) => attribute(processes).find((process) => process.pid === pid);

test('the nearest live agent wins and the outer one is still named', () => {
  const found = find([
    proc(10, 1, 'claude'),
    proc(20, 10, 'codex', { marks: claudeMarks(10) }),
    proc(30, 20, '/bin/zsh'),
    proc(40, 30, 'node', { marks: claudeMarks(10) }),
  ], 40);
  assert.equal(found.agent.name, 'codex');
  assert.equal(found.agent.pid, 20);
  assert.equal(found.agent.evidence, 'chain');
  assert.equal(found.agent.session, null);
  assert.deepEqual(found.agent.inside, { name: 'claude', pid: 10, session: S1 });
});

test('a starter pid reused by a younger process means the agent has exited', () => {
  const found = find([proc(90, 1, 'claude', { start: 900 }), proc(50, 1, 'node', { marks: claudeMarks(90) })], 50);
  assert.equal(found.agent.status, 'leftover');
});

test('an older live process we do not recognise is not proof that the agent has exited', () => {
  const found = find([proc(10, 1, 'renamed-agent'), proc(50, 1, 'node', { marks: claudeMarks(10) })], 50);
  assert.equal(found.agent.status, 'detached');
});

test('a process started in the same second as the reused pid is not called a leftover', () => {
  const found = find([proc(90, 1, 'Mail', { start: 50 }), proc(50, 1, 'node', { marks: claudeMarks(90) })], 50);
  assert.equal(found.agent.status, 'detached');
});

test('a session resumed under a new pid is not a leftover', () => {
  const found = find([
    proc(50, 1, 'node', { marks: claudeMarks(10) }),
    proc(60, 1, 'claude'),
    proc(70, 60, 'node', { marks: claudeMarks(60) }),
  ], 50);
  assert.equal(found.agent.status, 'detached');
});

test('a command typed in a tmux an exited agent opened is not a leftover', () => {
  const found = find([
    proc(20, 1, 'tmux', { marks: claudeMarks(10) }),
    proc(30, 20, '-zsh', { marks: claudeMarks(10) }),
    proc(40, 30, 'vim', { marks: claudeMarks(10) }),
  ], 40);
  assert.equal(found.agent.status, 'detached');
});

test('a pane alone is not an agent', () => {
  const found = find([proc(20, 1, 'herdr-core'), proc(30, 20, 'vim', { marks: { HC_TERMINAL_ID: 't7' } })], 30);
  assert.equal(found.agent, null);
  assert.deepEqual(found.pane, { kind: 'herdr-core', id: 't7' });
  assert.equal(found.starter, 'herdr-core pane');
});

test('an orphan with hidden marks gets a likely starter from its process group, never leftover', () => {
  const found = find([
    proc(51, 1, 'node', { pgid: 50, marks: claudeMarks(10) }),
    proc(52, 1, '/bin/sleep', { pgid: 50 }),
  ], 52);
  assert.equal(found.agent.evidence, 'group');
  assert.equal(found.agent.status, 'detached');
});

test('a server that overwrote its own marks is traced through the marks of a living parent', () => {
  const processes = [proc(50, 1, 'node', { marks: { ...claudeMarks(10), HC_TERMINAL_ID: 't7' } }), proc(60, 50, 'next-server (v16)')];
  const found = find(processes, 60);
  assert.deepEqual(found.agent, { name: 'claude', pid: 10, session: S1, evidence: 'parent-mark', status: 'leftover' });
  assert.deepEqual(found.pane, { kind: 'herdr-core', id: 't7' });
});

test('marks a tmux server inherited never make what runs in it a leftover', () => {
  const found = find([proc(20, 1, 'tmux', { marks: claudeMarks(10) }), proc(30, 20, '/bin/zsh')], 30);
  assert.equal(found.agent.status, 'detached');
});

test('a person\'s app is named by the app at the top of its parent chain', () => {
  const found = find([proc(20, 1, '/Applications/Chrome.app/Contents/MacOS/Chrome'), proc(30, 20, '/x/Chrome Helper')], 30);
  assert.equal(found.agent, null);
  assert.equal(found.starter, 'Chrome');
});

test('agents that run as scripts are recognised, agent words in arguments are not', () => {
  const rows = attribute([
    proc(10, 1, '/usr/local/bin/node', { command: 'node --no-warnings /opt/bin/gemini' }),
    proc(20, 1, '/usr/local/bin/node', { command: 'node server.js claude' }),
    proc(30, 1, '/usr/bin/grep', { command: 'grep claude' }),
  ]);
  assert.deepEqual(rows.map((row) => row.isAgent), [true, false, false]);
});

test('code passed on the command line is neither a script name nor an agent', () => {
  const rows = attribute([
    proc(10, 1, '/bin/sh', { command: 'sh -c claude --resume' }),
    proc(20, 1, '/bin/zsh', { command: '/bin/zsh -lc codex && secret' }),
    proc(30, 1, '/usr/local/bin/node', { command: 'node -e gemini(token)' }),
  ]);
  assert.deepEqual(rows.map(({ isAgent, name }) => [isAgent, name]), [[false, 'sh'], [false, 'zsh'], [false, 'node']]);
});

test('imitated, conflicting and badly shaped marks are not used', () => {
  assert.deepEqual(readMarks('node a.js HC_TERMINAL_ID=fake', 'node a.js HC_TERMINAL_ID=fake PATH=/bin'), {});
  assert.deepEqual(readMarks('node a.js', 'node a.js X=a HC_TERMINAL_ID=fake HC_TERMINAL_ID=t1'), {});
  assert.deepEqual(readMarks('node a.js', 'node a.js CLAUDE_PID=-1 HC_TERMINAL_ID=\u001b[31m'), {});
  assert.deepEqual(readMarks('node other.js', 'node a.js HC_TERMINAL_ID=t1'), {});
  assert.deepEqual(readMarks('node a.js', 'node a.js HC_TERMINAL_ID=t1 SECRET_TOKEN=abc PWD=/a b/c Z=1'), { HC_TERMINAL_ID: 't1', PWD: '/a b/c' });
});

test('top memory units are read in kilobytes', () => {
  assert.deepEqual([...parseTop('PID    MEM\n12     10G+\n13*    165M\n14     2384K-\n')], [[12, 10485760], [13, 168960], [14, 2384]]);
});
