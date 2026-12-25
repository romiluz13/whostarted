import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { run, fakeAgent, SESSION } from './helpers.js';

const explain = (pid) => {
  const result = run([String(pid), '--json']);
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout).processes[0];
};

test('names the agent, session, pane and folder after the middle shell has exited', async (t) => {
  const { pid, agentPid, dir } = await fakeAgent(t);
  const found = explain(pid);
  assert.equal(found.pid, pid);
  assert.deepEqual(found.agent, { name: 'claude', pid: agentPid, session: SESSION, evidence: 'mark', status: 'running' });
  assert.deepEqual(found.pane, { kind: 'herdr-core', id: 't999' });
  assert.equal(found.folder, dir);
});

test('calls a process a leftover once the agent that started it has exited', async (t) => {
  const { pid, agentPid } = await fakeAgent(t, undefined, { lives: false });
  const found = explain(pid);
  assert.equal(found.agent.pid, agentPid);
  assert.equal(found.agent.status, 'leftover');
});

test('says unknown when macOS hides the environment and nothing else points to a starter', async (t) => {
  const { pid } = await fakeAgent(t, '/bin/sleep 60', { lives: false });
  // Some Macs, GitHub's runners among them, do not hide it.
  const { stdout } = spawnSync('/bin/ps', ['-Ewwo', 'command=', '-p', String(pid)], { encoding: 'utf8' });
  if (stdout.includes(SESSION)) return t.skip('this Mac shows the environment of its own programs');
  const found = explain(pid);
  assert.equal(found.agent, null);
  assert.equal(found.starter, 'unknown');
});
