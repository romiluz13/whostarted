import { homedir } from 'node:os';

export const clean = (text) => String(text).replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '');

export function memory(kb) {
  if (kb >= 1024 ** 2) return `${(kb / 1024 ** 2).toFixed(1)} GB`;
  return `${Math.round(kb / 1024)} MB`;
}

export const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function tilde(path) {
  const home = homedir();
  return path === home || path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path;
}

const cut = (text, width) => (text.length > width ? `${text.slice(0, Math.max(0, width - 1))}…` : text);

export function painter(stream) {
  const on = stream.isTTY && !process.env.NO_COLOR;
  const paint = (code) => (text) => (on ? `\u001b[${code}m${text}\u001b[0m` : text);
  return { bold: paint(1), dim: paint(2), warn: paint(33), good: paint(32) };
}

const STATUS = { leftover: ' (exited)', detached: ' (unsure)', running: '' };

function starterCell({ agent, starter, pane, isAgent }) {
  if (!agent && isAgent) return 'is an agent';
  if (!agent) return pane ? 'no agent seen' : starter;
  const session = agent.session ? ` ${agent.session.slice(0, 8)}` : '';
  const likely = agent.evidence === 'group' ? 'likely ' : '';
  return `${likely}${agent.name}${session}${STATUS[agent.status]}`;
}

const KNOWN = { chain: 'parents', mark: 'mark', 'parent-mark': 'mark', group: 'group' };
const folderOf = ({ folder, startFolder }) => (startFolder ? `${tilde(startFolder)} (start)` : folder ? tilde(folder) : '-');

export function table(processes, { measure, width, paint }) {
  const columns = [
    { title: measure === 'rss' ? 'RSS' : 'MEMORY', size: 8, right: true, cell: (p) => memory(p.memoryKb) },
    { title: 'CPU', size: 5, right: true, cell: (p) => `${Math.round(p.cpu)}%` },
    { title: 'PID', size: 6, right: true, cell: (p) => String(p.pid) },
    { title: 'PROCESS', size: 24, cell: (p) => p.name },
    { title: 'STARTED BY', size: 26, cell: starterCell },
    { title: 'PANE', size: 8, cell: (p) => p.pane?.id ?? '-' },
    { title: 'KNOWN BY', size: 8, cell: (p) => KNOWN[p.agent?.evidence] ?? '-', optional: true },
    { title: 'FOLDER', size: 0, cell: folderOf },
  ];
  const used = (list) => list.reduce((sum, column) => sum + column.size + 2, 0);
  let shown = columns;
  if (width - used(shown) < 16) shown = shown.filter((column) => !column.optional);
  const folderWidth = width - used(shown);
  if (folderWidth < 12) shown = shown.slice(0, -1);
  else shown = shown.map((column) => (column.title === 'FOLDER' ? { ...column, size: folderWidth } : column));
  const line = (values) => shown.map(({ size, right }, index) => {
    const text = cut(clean(values[index]), size);
    return right ? text.padStart(size) : text.padEnd(size);
  }).join('  ').trimEnd();
  return [
    paint.dim(line(shown.map((column) => column.title))),
    ...processes.map((process) => {
      const text = line(shown.map((column) => column.cell(process)));
      return process.agent?.status === 'leftover' ? paint.warn(text) : text;
    }),
  ].join('\n');
}

const VERB = { chain: 'started by', mark: 'started from', 'parent-mark': 'started from', group: 'likely from' };
const STATE = {
  running: 'still running',
  leftover: 'the agent process that started it has exited',
  detached: 'cannot tell whether that agent is still running',
};
const HOW = {
  chain: 'it is in the parent chain',
  mark: 'inherited mark in its environment',
  'parent-mark': 'inherited mark in the environment of a parent process',
  group: 'another process in its group carries the mark',
};
const who = ({ name, pid, session }) => [name, session && `session ${session}`, pid && `(pid ${pid})`].filter(Boolean).join(' ');

export function explanation(process, { paint, measure }) {
  const { agent, pane, starter } = process;
  const rows = [];
  if (agent) {
    rows.push([VERB[agent.evidence], who(agent)]);
    if (agent.inside) rows.push(['inside', who(agent.inside)]);
    rows.push(['status', STATE[agent.status]]);
  } else if (pane) rows.push(['started from', 'a terminal pane, no agent seen']);
  else rows.push(['started by', starter]);
  if (pane) rows.push(['pane', `${pane.id} (${pane.kind})`]);
  if (process.startFolder) rows.push(['start folder', tilde(process.startFolder)]);
  else if (process.folder) rows.push(['folder', tilde(process.folder)]);
  if (agent) rows.push(['how we know', HOW[agent.evidence]]);
  else if (pane) rows.push(['how we know', 'inherited pane mark']);
  else if (starter === 'unknown') rows.push(['why', 'no live parent and no mark we could read']);
  const unit = measure === 'rss' ? ' RSS' : '';
  const head = `${paint.bold(clean(process.name))}  ${memory(process.memoryKb)}${unit}  ${Math.round(process.cpu)}% cpu  pid ${process.pid}`;
  return [head, ...rows.map(([label, text]) => {
    const value = clean(text);
    return `  ${paint.dim(label.padEnd(13))} ${label === 'status' && agent.status === 'leftover' ? paint.warn(value) : value}`;
  })].join('\n');
}

export function totals(processes) {
  const started = processes.filter((process) => process.agent && !process.isAgent);
  const leftovers = started.filter((process) => process.agent.status === 'leftover');
  const sum = (list) => list.reduce((total, process) => total + process.memoryKb, 0);
  return {
    agents: processes.filter((process) => process.isAgent).length,
    started: started.length,
    startedKb: sum(started),
    leftovers: leftovers.length,
    leftoversKb: sum(leftovers),
  };
}
