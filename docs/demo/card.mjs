// Remakes docs/example-card.png, the card --share draws, from invented totals.
// usage, from the repository root: node docs/demo/card.mjs
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { card } from '../../lib/share.js';

const GB_IN_KB = 1024 ** 2;
const folder = mkdtempSync(join(tmpdir(), 'whostarted-card-'));
const svg = join(folder, 'card.svg');
writeFileSync(svg, card({ agents: 3, started: 41, startedKb: 14.6 * GB_IN_KB, leftovers: 9, leftoversKb: 3.1 * GB_IN_KB, unsure: 0 }));
execFileSync('/usr/bin/sips', ['-s', 'format', 'png', svg, '--out', 'docs/example-card.png'], { stdio: 'ignore' });
rmSync(folder, { recursive: true });
