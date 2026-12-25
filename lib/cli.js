import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { takeSnapshot, readFolders } from './snapshot.js';
import { attribute } from './attribute.js';
import { clean, count, explanation, memory, painter, table, totals } from './format.js';
import { share } from './share.js';
import { stop } from './stop.js';

const HELP = `whostarted: who started this?

  whostarted                 the processes using the most memory, and who started each
  whostarted blender         who started Blender (a name or a process id)
  whostarted --leftovers     only processes whose agent has exited
  whostarted stop 4242       ask, then stop that one process
  whostarted --share         save a picture with totals only: no names, no folders

  --limit N    rows to show (default 15)
  --json       the same facts as JSON
  --version    --help

Only "stop" changes anything, and only after you type yes.`;

const OPTIONS = {
  leftovers: { type: 'boolean' },
  share: { type: 'boolean' },
  json: { type: 'boolean' },
  limit: { type: 'string' },
  help: { type: 'boolean', short: 'h' },
  version: { type: 'boolean', short: 'v' },
};
const EXPLAIN_UP_TO = 3;

const publicView = ({ pid, name, memoryKb, cpu, isAgent, starter, agent, pane, folder, startFolder }) => ({
  pid, name: clean(name), memoryKb, cpuPercent: cpu, isAgent, starter: clean(starter), agent, pane, folder, startFolder,
});

async function addFolders(processes) {
  const folders = await readFolders(processes.map((process) => process.pid));
  return processes.map((process) => {
    const folder = folders.get(process.pid) ?? null;
    const { PWD } = process.marks;
    const startFolder = (!folder || folder === '/') && PWD !== '/' ? PWD ?? null : null;
    return { ...process, folder, startFolder };
  });
}

function usageError(message) {
  console.error(`${message}\nTry: whostarted --help`);
  return 2;
}

export async function main(args) {
  if (args[0] === 'stop') return args.length === 2 ? stop(args[1]) : usageError('stop takes exactly one process id.');
  let parsed;
  try {
    parsed = parseArgs({ args, options: OPTIONS, allowPositionals: true });
  } catch (error) {
    return usageError(error.message);
  }
  const { values, positionals } = parsed;
  if (values.help) return console.log(HELP) ?? 0;
  if (values.version) {
    console.log(JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version);
    return 0;
  }
  if (values.limit !== undefined && !/^[1-9]\d*$/.test(values.limit)) return usageError('--limit needs a whole number above 0.');
  const query = positionals.join(' ');

  if (process.stderr.isTTY) process.stderr.write('reading memory...\r');
  const { measure, processes } = await takeSnapshot();
  if (process.stderr.isTTY) process.stderr.write('\u001b[K');
  const all = attribute(processes)
    .filter((entry) => entry.pid !== process.pid && entry.ppid !== process.pid)
    .sort((a, b) => b.memoryKb - a.memoryKb);
  const sums = totals(all);
  if (values.share) return share(sums);

  let found = all;
  if (values.leftovers) found = found.filter((entry) => entry.agent?.status === 'leftover');
  if (query) {
    found = /^\d+$/.test(query)
      ? found.filter((entry) => entry.pid === Number(query))
      : found.filter((entry) => entry.name.toLowerCase().includes(query.toLowerCase()));
    if (found.length === 0) {
      console.error(`No running process matches "${clean(query)}".`);
      return 1;
    }
  }
  const shown = await addFolders(found.slice(0, Number(values.limit ?? 15)));
  if (values.json) {
    console.log(JSON.stringify({ measure, matches: found.length, totals: sums, processes: shown.map(publicView) }, null, 2));
    return 0;
  }

  const paint = painter(process.stdout);
  if (query && found.length <= EXPLAIN_UP_TO) {
    console.log(shown.map((entry) => explanation(entry, { paint, measure })).join('\n\n'));
    return 0;
  }
  if (values.leftovers && found.length === 0) {
    console.log('No leftovers found.');
    return 0;
  }
  console.log(table(shown, { measure, paint, width: process.stdout.columns ?? 140 }));
  const total = memory(found.reduce((sum, entry) => sum + entry.memoryKb, 0));
  console.log('');
  if (query || values.leftovers) console.log(`${shown.length} of ${count(found.length, 'process', 'processes')} shown, ${total} in all.`);
  else {
    console.log(`${count(sums.agents, 'agent')} running. They started ${count(sums.started, 'process', 'processes')} using ${memory(sums.startedKb)}.`);
    if (sums.leftovers) console.log(paint.warn(`${count(sums.leftovers, 'leftover')} of exited agents: ${memory(sums.leftoversKb)}. See whostarted --leftovers`));
  }
  if (measure === 'rss') console.log(paint.dim('Memory is resident size (RSS): the fuller figure from top took too long.'));
  console.log(paint.dim('Nothing was changed. "whostarted <name or pid>" explains one, "whostarted stop <pid>" asks first.'));
  return 0;
}
