// Sets the scene for demo.tape: a stand-in named "claude" that leaves the marks
// Claude Code leaves, and starts a server through a shell that exits at once.
// usage: node stage.mjs <empty folder>
import { spawn } from 'node:child_process';
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const home = process.argv[2];
const folder = join(home, 'work', 'lamp-scene');
mkdirSync(folder, { recursive: true });
writeFileSync(join(folder, 'lamp-server.js'), `const held = require('node:crypto').randomFillSync(Buffer.alloc(600 * 2 ** 20));
setTimeout(() => held, 600000);
`);
writeFileSync(join(home, 'claude'), `#!/usr/bin/env node
const env = { ...process.env, CLAUDECODE: '1', CLAUDE_PID: String(process.pid),
  CLAUDE_CODE_SESSION_ID: '7c1e41d0-5b1f-4e0a-9c55-2f6d8a1b3c90', HC_TERMINAL_ID: 't12k' };
require('node:child_process').spawn('/bin/sh', ['-c', 'node lamp-server.js >/dev/null 2>&1 & echo $! > ../../server.pid'],
  { env, cwd: ${JSON.stringify(folder)}, stdio: 'ignore' });
setTimeout(() => {}, 600000);
`);
chmodSync(join(home, 'claude'), 0o755);
const agent = spawn(join(home, 'claude'), [], { env: { PATH: process.env.PATH, HOME: home }, stdio: 'ignore', detached: true });
writeFileSync(join(home, 'agent.pid'), String(agent.pid));
agent.unref();
