import { createInterface } from 'node:readline/promises';
import { takeSnapshot, readFolders, readIdentity } from './snapshot.js';
import { attribute } from './attribute.js';
import { explanation, painter } from './format.js';

async function askAtTerminal(question) {
  const lines = createInterface({ input: process.stdin, output: process.stdout });
  const closed = new Promise((resolve) => lines.once('close', () => resolve('')));
  try {
    return await Promise.race([lines.question(question), closed]);
  } finally {
    lines.close();
  }
}

const gone = (pid) => {
  try {
    process.kill(pid, 0);
    return false;
  } catch (error) {
    return error.code === 'ESRCH';
  }
};

async function exitsWithin(pid, ms) {
  for (const end = Date.now() + ms; Date.now() < end;) {
    if (gone(pid)) return true;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return gone(pid);
}

export async function stop(input, {
  interactive = Boolean(process.stdin.isTTY && process.stdout.isTTY),
  ask = askAtTerminal,
  signal = (pid, name) => process.kill(pid, name),
  identity = readIdentity,
  say = (line, isError) => (isError ? console.error(line) : console.log(line)),
} = {}) {
  const fail = (line) => { say(line, true); return 2; };
  if (!/^[1-9]\d*$/.test(input ?? '') || Number(input) < 2) return fail('stop needs one process id, for example: whostarted stop 4242');
  if (!interactive) return fail('stop only works at a terminal, where a person can answer. Nothing was stopped.');
  const pid = Number(input);

  const before = await identity(pid);
  const { measure, processes } = await takeSnapshot({ memory: false });
  const target = attribute(processes).find((process) => process.pid === pid);
  if (!before || !target) return fail(`There is no process ${pid}. Nothing was stopped.`);
  if (target.uid !== process.getuid()) return fail(`Process ${pid} belongs to another user. Nothing was stopped.`);
  const parentOf = new Map(processes.map((entry) => [entry.pid, entry.ppid]));
  for (let own = process.pid; own > 1; own = parentOf.get(own) ?? 0) {
    if (own === pid) return fail(`Process ${pid} is whostarted itself or one of its parents. Nothing was stopped.`);
  }

  const folder = (await readFolders([pid])).get(pid) ?? null;
  say(explanation({ ...target, folder }, { paint: painter(process.stdout), measure }));
  const answer = await ask('\nType yes to stop this one process: ');
  if (answer.trim() !== 'yes') {
    say('Nothing was stopped.');
    return 1;
  }
  if ((await identity(pid)) !== before) return fail(`Process ${pid} changed or exited while you were deciding. Nothing was stopped.`);
  try {
    signal(pid, 'SIGTERM');
  } catch (error) {
    if (error.code !== 'ESRCH') return fail(`macOS refused to signal process ${pid} (${error.code}). Nothing was stopped.`);
    say(`Process ${pid} had already exited.`);
    return 0;
  }
  say((await exitsWithin(pid, 2000))
    ? `Process ${pid} was asked to quit and has exited.`
    : `Process ${pid} was asked to quit but is still running. whostarted does not force it.`);
  return 0;
}
