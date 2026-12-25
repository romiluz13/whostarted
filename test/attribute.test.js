import { test } from 'node:test';
import assert from 'node:assert/strict';
import { attribute } from '../lib/attribute.js';
import { explanation, painter, totals } from '../lib/format.js';
import { readMarks, parseTop, withMemory } from '../lib/snapshot.js';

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

test('a command left by a shell in a tmux an exited agent opened is not a leftover, nor is that tmux', () => {
  const rows = attribute([
    proc(20, 1, 'tmux', { marks: claudeMarks(10) }),
    proc(40, 1, 'node', { marks: { ...claudeMarks(10), TMUX_PANE: '%0' } }),
    proc(41, 1, 'node', { marks: { ...claudeMarks(11, '99999999-2222-4333-8444-555555555555'), TMUX_PANE: '%0' } }),
  ]);
  assert.deepEqual(rows.map((row) => row.agent.status), ['detached', 'detached', 'leftover']);
});

test('what runs inside an editor an exited agent opened is not a leftover', () => {
  for (const host of ['/Applications/Visual Studio Code.app/Contents/MacOS/Electron', '/x/Cursor', '/x/Hyper', '/x/zed', '/x/iTermServer-3.5']) {
    const found = find([proc(20, 1, host), proc(30, 20, 'node', { marks: claudeMarks(10) })], 30);
    assert.equal(found.agent.status, 'detached', host);
  }
});

test('marks without a starter process id are never a leftover', () => {
  const found = find([proc(50, 1, 'node', { marks: { CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: S1 } })], 50);
  assert.equal(found.agent.status, 'detached');
});

test('the process group is used only for orphans and never from their own children', () => {
  const live = find([proc(20, 1, 'Mail'), proc(51, 1, 'node', { pgid: 50, marks: claudeMarks(10) }), proc(52, 20, '/bin/sleep', { pgid: 50 })], 52);
  assert.equal(live.agent, null);
  const parent = find([proc(50, 1, '/bin/zsh', { pgid: 50 }), proc(51, 50, 'node', { pgid: 50, marks: claudeMarks(10) })], 50);
  assert.equal(parent.agent, null);
});

test('the start folder never carries the value of another variable', () => {
  for (const next of ['my-app.token=hunter2', 'BASH_FUNC_x%%=() { hunter2; }', 'a-b=hunter2']) {
    assert.deepEqual(readMarks('node a.js', `node a.js PWD=/tmp/a b ${next}`), { PWD: '/tmp/a b' });
  }
});

test('marks are read only when the command is the exact start of the line', () => {
  assert.deepEqual(readMarks('node a.js', 'node b.js  X=1 HC_TERMINAL_ID=t1'), {});
});

test('arguments are never shown as a script name', () => {
  const names = [
    ['/bin/sh', 'sh -s -- --token K10secret'],
    ['/bin/bash', 'bash -cl deploy --key=abc'],
    ['/usr/local/bin/node', 'node --require secret.js app.js'],
    ['/usr/local/bin/node', 'node --max-old-space-size=8192 --no-warnings /srv/app.js'],
  ].map(([comm, command]) => find([proc(9, 1, comm, { command })], 9).name);
  assert.deepEqual(names, ['sh', 'bash', 'node', 'node app.js']);
});

test('a launcher script and the agent it runs count as one agent', () => {
  const rows = attribute([
    proc(10, 1, '/usr/local/bin/node', { command: 'node /opt/bin/codex' }),
    proc(11, 10, 'codex'),
    proc(12, 11, '/bin/zsh'),
    proc(13, 12, 'codex'),
  ]);
  assert.equal(totals(rows).agents, 2);
});

test('control characters in a process name never reach the terminal', () => {
  const found = find([proc(9, 1, '/x/evil\u001b[2J\u202ename')], 9);
  assert.ok(explanation(found, { paint: painter({}), measure: 'footprint' }).startsWith('evil[2Jname  '));
});

test('memory that top did not report is shown as unknown, not as zero', () => {
  const found = find([proc(9, 1, 'node', { memoryKb: null })], 9);
  assert.match(explanation(found, { paint: painter({}), measure: 'footprint' }), /memory unknown/);
  assert.equal(totals([found]).startedKb, 0);
});

test('what runs inside any Mac app an exited agent opened is unsure, the app itself is a leftover', () => {
  const rows = attribute([
    proc(20, 1, '/Applications/PyCharm.app/Contents/MacOS/pycharm', { marks: claudeMarks(10) }),
    proc(30, 20, '/bin/zsh', { marks: claudeMarks(10) }),
    proc(40, 1, 'Herdr', { marks: claudeMarks(11) }),
  ]);
  assert.deepEqual(rows.map((row) => row.agent.status), ['leftover', 'detached', 'detached']);
});

test('memory measures are never mixed: a row top left out stays unknown', () => {
  const rows = [{ pid: 1, rss: 500 }, { pid: 2, rss: 600 }];
  assert.deepEqual(withMemory(rows, new Map([[1, 900]])), { measure: 'footprint', rows: [{ pid: 1, rss: 500, memoryKb: 900 }, { pid: 2, rss: 600, memoryKb: null }] });
  assert.deepEqual(withMemory(rows, new Map()).rows.map((row) => row.memoryKb), [500, 600]);
});

test('an agent script is recognised after flags, while flag values are never shown', () => {
  const rows = attribute([
    proc(1001, 1, '/usr/bin/python3', { command: 'python3 -u /opt/bin/aider' }),
    proc(1002, 1, '/usr/local/bin/node', { command: 'node --experimental-strip-types /opt/bin/gemini' }),
    proc(1003, 1, '/usr/local/bin/node', { command: 'node --title=my secret app.js' }),
    proc(1004, 1, '/usr/local/bin/node', { command: 'node --inspect 9229 app.js' }),
    proc(1005, 1, '/bin/zsh', { command: 'zsh -c /opt/bin/claude hello' }),
  ]);
  assert.deepEqual(rows.map((row) => row.name), ['aider', 'gemini', 'node', 'node', 'zsh']);
});

test('an app keeps its spaces in its name, and a rewritten title is cut to its first word', () => {
  const rows = attribute([
    proc(1, 0, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', { kernelName: 'Google Chrome' }),
    proc(2, 0, '/Applications/A.app/Contents/MacOS/Google Chrome Helper (Renderer)', { kernelName: 'Google Chrome He' }),
    proc(3, 0, '/Library/Application Support/Tool/tool', { kernelName: 'tool' }),
    proc(4, 0, 'npm exec some-tool', { kernelName: 'node' }),
    proc(5, 0, 'postgres: walwriter', { kernelName: 'postgres' }),
    proc(6, 0, 'tool secret'),
  ]);
  assert.deepEqual(rows.map((row) => row.name), ['Google Chrome', 'Google Chrome Helper (Renderer)', 'tool', 'npm', 'postgres', 'tool']);
});

test('an agent started directly by another agent counts as its own', () => {
  assert.equal(totals(attribute([proc(10, 1, 'claude'), proc(11, 10, 'claude')])).agents, 2);
});

test('a folder named after an agent, given to a flag, does not make a program an agent', () => {
  const rows = attribute([
    ['/opt/bin/bun', 'bun --cwd /work/gemini server.js'],
    ['/usr/local/bin/node', 'node --watch-path /work/gemini /work/gemini/server.js'],
    ['/usr/local/bin/node', 'node --env-file /etc/claude app.js'],
    ['/bin/bash', 'bash --rcfile /x/claude.sh'],
  ].map(([comm, command], index) => proc(1001 + index, 1, comm, { command })));
  assert.deepEqual(rows.map((row) => row.isAgent), [false, false, false, false]);
});

test('the workers of a leftover Python server are leftovers too', () => {
  const python = '/opt/homebrew/Frameworks/Python.framework/Versions/3.13/Resources/Python.app/Contents/MacOS/Python';
  const rows = attribute([
    proc(50, 1, python, { command: 'Python serve.py', marks: claudeMarks(10) }),
    proc(51, 50, python, { command: 'Python serve.py', marks: claudeMarks(10) }),
  ]);
  assert.deepEqual(rows.map((row) => row.agent.status), ['leftover', 'leftover']);
});
