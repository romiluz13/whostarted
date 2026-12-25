import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);

test('the package has no dependencies and loads nothing that can reach the network', () => {
  const manifest = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'));
  assert.equal(manifest.dependencies, undefined);
  const allowed = new Set(['node:child_process', 'node:fs', 'node:os', 'node:util', 'node:readline/promises']);
  for (const file of readdirSync(new URL('lib/', root))) {
    const source = readFileSync(new URL(`lib/${file}`, root), 'utf8');
    assert.ok(!/\bfetch\(|WebSocket|import\(|require\(/.test(source), file);
    for (const [, from] of source.matchAll(/from '([^']+)'/g)) assert.ok(from.startsWith('./') || allowed.has(from), `${file} imports ${from}`);
  }
});
