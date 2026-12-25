import { test } from 'node:test';
import assert from 'node:assert/strict';
import { attribute } from '../lib/attribute.js';
import { explanation, painter, table, totals } from '../lib/format.js';
import { card, sentence } from '../lib/share.js';
import { takeSnapshot } from '../lib/snapshot.js';

const SESSION = '7c1e41d0-5b1f-4e0a-9c55-2f6d8a1b3c90';
const paint = painter({});
const proc = (pid, ppid, comm, more = {}) => ({
  pid, ppid, pgid: pid, uid: 501, start: pid, comm, command: comm, marks: {}, cpu: 3, memoryKb: 2048, folder: '/work/shop/lamp-scene', startFolder: null, ...more,
});
const marks = (pid, session = SESSION) => ({ CLAUDECODE: '1', CLAUDE_PID: String(pid), CLAUDE_CODE_SESSION_ID: session, HC_TERMINAL_ID: 't12k' });
const rows = attribute([
  proc(10, 1, 'claude'),
  proc(20, 10, 'vite', { marks: marks(10) }),
  proc(30, 1, 'Blender', { marks: marks(10) }),
  proc(40, 1, 'a-server-with-a-very-long-name', { marks: marks(9, 'e4a90b72-1c3d-4f5e-8a6b-0d9c8b7a6f5e') }),
]);

for (const width of [60, 80, 100, 103, 104, 140]) {
  test(`the table fits ${width} columns and still says how sure each starter is`, () => {
    const lines = table(rows, { measure: 'footprint', width, paint }).split('\n');
    for (const line of lines) assert.ok(line.length <= width, `${line.length}: ${line}`);
    assert.match(lines[2], /by claude 7c1e/);
    assert.match(lines[3], /from claude 7c1e/);
    assert.match(lines[4], /from claude e4a9\S* \(exited\)/);
    if (width >= 80) assert.match(lines[2], /lamp-scene/);
  });
}

test('the explanation says that it is the agent that is still running', () => {
  assert.match(explanation(rows[2], { paint, measure: 'footprint' }), /\n {2}agent +still running/);
});

test('the picture does not claim that nothing was left when it could not tell', () => {
  const unsure = totals(attribute([proc(20, 1, 'node', { marks: { CLAUDECODE: '1' } })]));
  assert.equal(unsure.unsure, 1);
  for (const text of [card(unsure), sentence(unsure)]) {
    assert.match(text, /1 unsure/);
    assert.doesNotMatch(text, /Tidy/);
  }
});

test('an agent started from a versioned path is listed by its name', () => {
  assert.equal(attribute([proc(10, 1, '/x/claude/versions/2.1.3')])[0].name, 'claude');
});

test('when top is too slow every row uses resident size and says so', async () => {
  const { measure, processes } = await takeSnapshot({ topLimitMs: 1 });
  assert.equal(measure, 'rss');
  assert.ok(processes.every((process) => process.memoryKb === process.rss));
  assert.match(table(attribute(processes).slice(0, 1).map((p) => ({ ...p, folder: null })), { measure, width: 120, paint }), /^ +RSS/);
});
