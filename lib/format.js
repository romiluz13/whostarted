import { homedir } from 'node:os';
import { runsAsScript } from './attribute.js';

export const clean = (text) => String(text).replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '');

export function memory(kb) {
  if (kb === null) return '?';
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

const cutStart = (text, width) => (text.length > width ? `…${text.slice(text.length - width + 1)}` : text);

const STATUS = { leftover: ' (exited)', detached: ' (unsure)', running: '' };

const HOW_SURE = { chain: 'by', mark: 'from', 'parent-mark': 'from', group: 'likely' };

function starterCell({ agent, starter, pane, isAgent }, narrow) {
  if (!agent) {
    if (isAgent) return 'is an agent';
    if (pane) return 'in a pane, no agent';
    return starter === 'unknown' ? starter : `by ${starter}`;
  }
  const session = agent.session ? ` ${agent.session.slice(0, narrow ? 4 : 8)}` : '';
  return `${HOW_SURE[agent.evidence]} ${agent.name}${session}${STATUS[agent.status]}`;
}

const folderOf = ({ folder, startFolder }) => tilde(startFolder ?? folder ?? '-');
const MIN_FOLDER = 12;
const NARROW = 104;

export function table(processes, { measure, width, paint }) {
  const narrow = width < NARROW;
  const columns = [
    { title: measure === 'rss' ? 'RSS' : 'MEMORY', size: 8, right: true, cell: (p) => memory(p.memoryKb) },
    { title: 'CPU', size: 5, right: true, cell: (p) => `${Math.round(p.cpu)}%`, wide: true },
    { title: 'PID', size: 6, right: true, cell: (p) => String(p.pid) },
    { title: 'PROCESS', size: narrow ? 14 : 24, cell: (p) => p.name },
    { title: 'STARTED', size: narrow ? 25 : 29, cell: (p) => starterCell(p, narrow) },
    { title: 'PANE', size: narrow ? 5 : 8, cell: (p) => p.pane?.id ?? '-' },
    { title: 'FOLDER', size: MIN_FOLDER, cell: folderOf, fromEnd: true },
  ].filter((column) => !narrow || !column.wide);
  const used = () => columns.reduce((sum, column) => sum + column.size + 2, -2);
  while (used() > width && columns.length > 4) columns.pop();
  if (columns.at(-1).title === 'FOLDER') columns.at(-1).size += width - used();
  const line = (values) => columns.map(({ size, right, fromEnd }, index) => {
    const text = (fromEnd ? cutStart : cut)(clean(values[index]), size);
    return right ? text.padStart(size) : text.padEnd(size);
  }).join('  ').trimEnd();
  return [
    paint.dim(line(columns.map((column) => column.title))),
    ...processes.map((process) => {
      const text = line(columns.map((column) => column.cell(process)));
      return process.agent?.status === 'leftover' ? paint.warn(text) : text;
    }),
  ].join('\n');
}

const VERB = { chain: 'started by', mark: 'started from', 'parent-mark': 'started from', group: 'likely from' };
const STATE = {
  running: 'still running',
  leftover: 'has exited',
  detached: 'unsure: it may still be running, or a person may have started this',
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
    rows.push(['agent', STATE[agent.status]]);
  } else if (pane) rows.push(['started from', 'a terminal pane, no agent seen']);
  else rows.push(['started by', starter]);
  if (pane) rows.push(['pane', `${pane.id} (${pane.kind})`]);
  if (process.startFolder) rows.push(['start folder', tilde(process.startFolder)]);
  else if (process.folder) rows.push(['folder', tilde(process.folder)]);
  if (agent) rows.push(['how we know', HOW[agent.evidence]]);
  else if (pane) rows.push(['how we know', 'inherited pane mark']);
  else if (starter === 'unknown') rows.push(['why', 'no live parent and no mark we could read']);
  const unit = measure === 'rss' ? ' RSS' : '';
  const size = process.memoryKb === null ? 'memory unknown' : `${memory(process.memoryKb)}${unit}`;
  const head = `${paint.bold(clean(process.name))}  ${size}  ${Math.round(process.cpu)}% cpu  pid ${process.pid}`;
  return [head, ...rows.map(([label, text]) => {
    const value = clean(text);
    return `  ${paint.dim(label.padEnd(13))} ${label === 'agent' && agent.status === 'leftover' ? paint.warn(value) : value}`;
  })].join('\n');
}

export function totals(processes) {
  const started = processes.filter((process) => process.agent && !process.isAgent);
  const leftovers = started.filter((process) => process.agent.status === 'leftover');
  const scripts = new Set(processes.filter(runsAsScript).map((process) => process.pid));
  const launchedAgent = ({ agent, name, ppid }) => agent?.evidence === 'chain' && agent.name === name && agent.pid === ppid && scripts.has(ppid);
  const sum = (list) => list.reduce((total, process) => total + process.memoryKb, 0);
  return {
    agents: processes.filter((process) => process.isAgent && !launchedAgent(process)).length,
    started: started.length,
    startedKb: sum(started),
    leftovers: leftovers.length,
    leftoversKb: sum(leftovers),
    unsure: started.filter((process) => process.agent.status === 'detached').length,
  };
}
