import { execFile } from 'node:child_process';

const env = { ...process.env, LC_ALL: 'C' };
const TOP_LIMIT_MS = 8000;

function capture(file, args, timeout = 20000) {
  return new Promise((resolve) => {
    execFile(file, args, { env, timeout, killSignal: 'SIGKILL', maxBuffer: 256 * 1024 * 1024 }, (error, stdout) => {
      resolve({ ok: !error, out: stdout ?? '' });
    });
  });
}

const PANES = [
  ['HC_TERMINAL_ID', 'herdr-core'],
  ['HERDR_PANE_ID', 'herdr'],
  ['TMUX_PANE', 'tmux'],
  ['ZELLIJ_PANE_ID', 'zellij'],
  ['WEZTERM_PANE', 'wezterm'],
  ['KITTY_WINDOW_ID', 'kitty'],
  ['ITERM_SESSION_ID', 'iTerm2'],
  ['TERM_SESSION_ID', 'Terminal'],
];
const PANE_ID = /^[\w%:.@-]{1,80}$/;
const SHAPES = {
  CLAUDECODE: /^1$/,
  CLAUDE_PID: /^[1-9]\d{0,9}$/,
  CLAUDE_CODE_SESSION_ID: /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i,
  PWD: /^\/.*$/,
  ...Object.fromEntries(PANES.map(([name]) => [name, PANE_ID])),
};

// ps prints arguments and environment as one line, so a value can imitate a mark.
// Only listed names with a valid shape and a single value count.
export function readMarks(command, withEnvironment) {
  if (!command || !withEnvironment?.startsWith(`${command} `)) return {};
  const text = withEnvironment.slice(command.length);
  const marks = {};
  for (const [name, shape] of Object.entries(SHAPES)) {
    const pattern = name === 'PWD'
      ? / PWD=(.*?)(?= [^\s=]+=|$)/g
      : new RegExp(` ${name}=(\\S*)`, 'g');
    const values = new Set([...text.matchAll(pattern)].map((match) => match[1]));
    const [value] = values;
    if (values.size === 1 && shape.test(value)) marks[name] = value;
  }
  return marks;
}

export function paneOf(marks) {
  for (const [name, kind] of PANES) if (marks[name]) return { kind, id: marks[name] };
  return null;
}

const byPid = (out) => {
  const map = new Map();
  for (const line of out.split('\n')) {
    const match = /^\s*(\d+) (.*)$/.exec(line);
    if (match) map.set(Number(match[1]), match[2]);
  }
  return map;
};

const UNIT = { B: 1 / 1024, K: 1, M: 1024, G: 1024 ** 2, T: 1024 ** 3 };
export function parseTop(out) {
  const map = new Map();
  for (const line of out.split('\n')) {
    const match = /^\s*(\d+)\*?\s+([\d.]+)([BKMGT])[+-]?\s*$/.exec(line);
    if (match) map.set(Number(match[1]), Number(match[2]) * UNIT[match[3]]);
  }
  return map;
}

const FIELDS = 'pid=,ppid=,pgid=,uid=,rss=,pcpu=,lstart=,comm=';
const ROW = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+([\d.]+)\s+(\w{3} \w{3}\s+\d+ [\d:]+ \d{4})\s+(.*)$/;

function parseTable(out) {
  const rows = [];
  for (const line of out.split('\n')) {
    const match = ROW.exec(line);
    if (!match) continue;
    const [pid, ppid, pgid, uid, rss, cpu] = match.slice(1, 7).map(Number);
    rows.push({ pid, ppid, pgid, uid, rss, cpu, start: Date.parse(match[7]) / 1000, comm: match[8] });
  }
  return rows;
}

export function withMemory(rows, footprint) {
  const measured = footprint.size > 0;
  return {
    measure: measured ? 'footprint' : 'rss',
    rows: rows.map((row) => ({ ...row, memoryKb: measured ? footprint.get(row.pid) ?? null : row.rss })),
  };
}

export async function takeSnapshot({ memory = true, topLimitMs = TOP_LIMIT_MS } = {}) {
  const [table, kernelNames, commands, environments, top] = await Promise.all([
    capture('/bin/ps', ['-axo', FIELDS]),
    capture('/bin/ps', ['-axo', 'pid=,ucomm=']),
    capture('/bin/ps', ['-axwwo', 'pid=,command=']),
    capture('/bin/ps', ['-axEwwo', 'pid=,command=']),
    memory ? capture('/usr/bin/top', ['-F', '-R', '-l', '1', '-stats', 'pid,mem'], topLimitMs) : { ok: false },
  ]);
  const parsed = parseTable(table.out);
  if (!table.ok || parsed.length === 0) throw new Error('could not read the process list from ps');
  const kernelNameOf = byPid(kernelNames.out);
  const commandOf = byPid(commands.out);
  const environmentOf = byPid(environments.out);
  const { measure, rows } = withMemory(parsed, top.ok ? parseTop(top.out) : new Map());
  return {
    measure,
    processes: rows.map((row) => {
      const command = commandOf.get(row.pid) ?? '';
      return {
        ...row,
        kernelName: kernelNameOf.get(row.pid)?.trim(),
        command,
        marks: readMarks(command, environmentOf.get(row.pid)),
      };
    }),
  };
}

export async function readFolders(pids) {
  const folders = new Map();
  if (pids.length === 0) return folders;
  const { out } = await capture('/usr/sbin/lsof', ['-a', '-d', 'cwd', '-p', pids.join(','), '-Fpn']);
  let pid;
  for (const line of out.split('\n')) {
    if (line[0] === 'p') pid = Number(line.slice(1));
    if (line[0] === 'n' && line[1] === '/') folders.set(pid, line.slice(1));
  }
  return folders;
}

export async function readIdentity(pid) {
  const { ok, out } = await capture('/bin/ps', ['-wwo', 'uid=,lstart=,command=', '-p', String(pid)]);
  return ok && out.trim() ? out.trim() : null;
}
