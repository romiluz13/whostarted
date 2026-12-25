import { paneOf } from './snapshot.js';

const AGENTS = new Set(['claude', 'codex', 'opencode', 'gemini', 'aider', 'cursor-agent', 'droid', 'copilot']);
const INTERPRETERS = /^-?(node|bun|deno|python[\d.]*|Python|sh|bash|zsh)$/;
// Flags that take no value we could mistake for a script. After any other flag the next word may be code or a secret.
const PLAIN_FLAG = /^(-u|--(no-[\w-]+|enable-source-maps|experimental-strip-types|max-old-space-size=\d+))$/;
const TERMINALS = /^(tmux.*|screen|SCREEN|zellij|herdr-core|herdr|Terminal|iTerm2|ghostty|kitty|wezterm.*|alacritty|Herdr|WarpTerminal|stable|Hyper|zed|Electron|Code|Cursor|iTermServer.*)$/;
const base = (path) => path.slice(path.lastIndexOf('/') + 1);

function scriptOf(process) {
  if (!INTERPRETERS.test(base(process.comm))) return null;
  for (const word of process.command.split(' ').slice(1)) {
    if (word && !word.startsWith('-')) return base(word);
    if (word && !PLAIN_FLAG.test(word)) return null;
  }
  return null;
}

export const runsAsScript = (process) => INTERPRETERS.test(base(process.comm));

export function agentName(process) {
  const script = scriptOf(process)?.replace(/\.(js|mjs|cjs|py|sh)$/, '');
  if (AGENTS.has(script)) return script;
  const name = base(process.comm);
  if (AGENTS.has(name)) return name;
  return /\/claude\/versions\/[^/]+$/.test(process.comm) ? 'claude' : null;
}

// A program can rewrite its title and put arguments, even secrets, in it. The kernel's own name for it
// (cut at 16 characters) tells a real name with spaces from a rewritten title.
function programName({ comm, kernelName = '' }) {
  const name = base(comm).trim();
  if (!/\s/.test(comm.trim())) return name;
  const real = kernelName.length >= 16 ? name.startsWith(kernelName) : name === kernelName;
  if (real) return name.replace(/\s--?\w.*$/, '');
  if (comm.startsWith('/') && kernelName) return kernelName;
  return base(comm.trim().split(/\s/)[0]).replace(/:$/, '');
}

export function displayName(process) {
  const agent = agentName(process);
  if (agent) return agent;
  const name = programName(process);
  const script = scriptOf(process);
  return script ? `${name} ${script}` : name;
}

const isSystem = (comm) => /^\/(System|usr\/libexec|usr\/sbin|sbin)\//.test(comm);

export function attribute(processes) {
  const table = new Map(processes.map((process) => [process.pid, process]));
  const names = new Map(processes.map((process) => [process.pid, agentName(process)]));

  const ancestors = (process) => {
    const chain = [];
    const seen = new Set([process.pid]);
    for (let next = table.get(process.ppid); next && next.pid > 1 && !seen.has(next.pid); next = table.get(next.ppid)) {
      seen.add(next.pid);
      chain.push(next);
    }
    return chain;
  };

  const chains = new Map(processes.map((process) => [process.pid, ancestors(process)]));
  const chainAgent = (process) => chains.get(process.pid).find((parent) => names.get(parent.pid));

  const openSessions = new Set();
  for (const process of processes) {
    const session = process.marks.CLAUDE_CODE_SESSION_ID;
    if (session && (chainAgent(process) || names.get(process.pid))) openSessions.add(session);
  }

  const isMarked = ({ marks }) => Boolean(marks.CLAUDECODE || marks.CLAUDE_PID || marks.CLAUDE_CODE_SESSION_ID);

  const isTerminal = ({ comm }) => TERMINALS.test(base(comm));
  // Homebrew's and Apple's python3 run from inside a Python.app; nobody types in that.
  const isApp = (process) => process.comm.includes('.app/Contents/MacOS/') && !runsAsScript(process);
  const markedTerminals = new Set(processes.filter(isTerminal).map(({ marks }) => marks.CLAUDE_PID).filter(Boolean));

  const markStatus = (process, carrier) => {
    const { CLAUDE_PID, CLAUDE_CODE_SESSION_ID } = carrier.marks;
    if (!CLAUDE_PID) return 'detached';
    const starter = table.get(Number(CLAUDE_PID));
    if (starter && starter.start <= carrier.start) return names.get(starter.pid) ? 'running' : 'detached';
    if (openSessions.has(CLAUDE_CODE_SESSION_ID)) return 'detached';
    // A terminal opened by an agent hands that agent's marks to whatever a person types in it later.
    const parents = chains.get(process.pid);
    if (markedTerminals.has(CLAUDE_PID) || isTerminal(process) || parents.some((parent) => isTerminal(parent) || isApp(parent))) return 'detached';
    return 'leftover';
  };

  const direct = (process) => {
    // A program that sets its own title, such as next-server, can overwrite its marks; its parents still have theirs.
    const carrier = [process, ...chains.get(process.pid)].find(isMarked);
    const { CLAUDE_PID, CLAUDE_CODE_SESSION_ID } = (carrier ?? process).marks;
    const marked = CLAUDE_PID ? Number(CLAUDE_PID) : null;
    const parent = chainAgent(process);
    if (parent) {
      const same = marked === null || marked === parent.pid;
      return {
        name: names.get(parent.pid),
        pid: parent.pid,
        session: same && names.get(parent.pid) === 'claude' ? CLAUDE_CODE_SESSION_ID ?? null : null,
        evidence: 'chain',
        status: 'running',
        ...(same ? {} : { inside: { name: 'claude', pid: marked, session: CLAUDE_CODE_SESSION_ID ?? null } }),
      };
    }
    if (!carrier) return null;
    const evidence = carrier === process ? 'mark' : 'parent-mark';
    return { name: 'claude', pid: marked, session: CLAUDE_CODE_SESSION_ID ?? null, evidence, status: markStatus(process, carrier) };
  };

  const owners = new Map(processes.map((process) => [process.pid, direct(process)]));

  const fromGroup = (process) => {
    if (process.ppid !== 1 || owners.get(process.pid) || names.get(process.pid)) return null;
    const peer = processes.find((other) => other.pgid === process.pgid && other.pid !== process.pid && owners.get(other.pid)
      && !chains.get(other.pid).includes(process));
    if (!peer) return null;
    const { status, inside, ...agent } = owners.get(peer.pid);
    return { ...agent, evidence: 'group', status: status === 'running' ? 'running' : 'detached' };
  };

  return processes.map((process) => {
    const chain = chains.get(process.pid);
    const agent = owners.get(process.pid) ?? fromGroup(process);
    const pane = paneOf(process.marks) ?? chain.map((parent) => paneOf(parent.marks)).find(Boolean) ?? null;
    const root = chain.at(-1);
    let starter = 'unknown';
    if (agent) starter = agent.name;
    else if (pane) starter = `${pane.kind} pane`;
    else if (root) starter = displayName(root);
    else if (isSystem(process.comm)) starter = 'macOS';
    return { ...process, name: displayName(process), isAgent: Boolean(names.get(process.pid)), agent, pane, starter };
  });
}
