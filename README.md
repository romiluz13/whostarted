<h1 align="center">
  <img src="https://raw.githubusercontent.com/romiluz13/whostarted/main/docs/logo.svg" width="80" alt=""><br>
  whostarted
</h1>

<p align="center"><b>Something is eating your Mac's memory. Find out which coding agent started it.</b></p>

<p align="center">
  <a href="https://www.npmjs.com/package/whostarted"><img src="https://img.shields.io/npm/v/whostarted?color=E0183F&label=npm" alt="npm version"></a>
  <a href="https://github.com/romiluz13/whostarted/actions/workflows/test.yml"><img src="https://github.com/romiluz13/whostarted/actions/workflows/test.yml/badge.svg" alt="tests"></a>
  <a href="https://github.com/romiluz13/whostarted/blob/main/LICENSE"><img src="https://img.shields.io/badge/licence-MIT-2A0F33" alt="MIT licence"></a>
</p>

```sh
npx whostarted
```

<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="https://raw.githubusercontent.com/romiluz13/whostarted/main/docs/demo-still.png">
    <img src="https://raw.githubusercontent.com/romiluz13/whostarted/main/docs/demo.gif" width="760" alt="whostarted traces a 614 MB server to a Claude session, pane and folder. The session closes, and the answer changes to: has exited. Then whostarted stop asks, and stops that one process.">
  </picture>
</p>

<p align="center"><sub>Real output from the real tool. The agent is a stand-in, so nobody's sessions are on show. <code>stop</code> shows resident memory (RSS), so its figure differs.</sub></p>

## "Blender is at 10 GB. What's running it?"

That question started this project. It was asked on a Mac running many coding agents at once, while Blender's memory kept climbing. Was one of the agents behind it? Which one?

Activity Monitor shows *what* is running, not *who asked for it*. And the trail is usually cold. An agent opens a shell, the shell starts the program, and the shell exits. macOS then lists the program under `launchd`, as if it had started itself.

But the program still carries a luggage tag. Claude Code leaves its session id on the commands it runs, and herdr, tmux, WezTerm, kitty and iTerm2 leave a pane id. The tag stays on after the shell is gone.

`whostarted` reads the tag:

```console
$ whostarted blender
Blender  10.2 GB  84% cpu  pid 41877
  started from  claude session 7c1e41d0-5b1f-4e0a-9c55-2f6d8a1b3c90 (pid 40112)
  agent         still running
  pane          t12k (herdr-core)
  folder        ~/work/lamp-scene
  how we know   inherited mark in its environment
```

Now you know which session to ask, where it is, and what it was working on. (The numbers and ids in this example are invented.)

## Install

You need a **Mac** and **Node 18.3 or later**. Check with `node --version`. If you don't have Node, get it from [nodejs.org](https://nodejs.org) or run `brew install node`.

**Try it without installing.** The first time, npm asks `Ok to proceed?`. Press Enter.

```sh
npx whostarted
```

**Keep it.** This gives you the `whostarted` command in every terminal.

```sh
npm install -g whostarted
whostarted --version
```

If that fails with `EACCES`, your Node folder needs admin rights. You don't need `sudo`: skip the install and put `npx` before every command below.

**Update or remove it.**

```sh
npm install -g whostarted@latest
npm uninstall -g whostarted
```

**Run it from source.** There is nothing to build and there are no dependencies.

```sh
git clone https://github.com/romiluz13/whostarted.git
cd whostarted
node bin/whostarted.js
```

## Use it

**1. See who is using your memory.**

```console
$ whostarted
  MEMORY    CPU     PID  PROCESS                   STARTED                        PANE      FOLDER
 10.2 GB    84%   41877  Blender                   from claude 7c1e41d0           t12k      ~/work/lamp-scene
  1.9 GB     4%     500  firefox                   unknown                        -         /
  1.3 GB    12%   42003  node vite.js              by claude 7c1e41d0             t12k      ~/work/lamp-scene/site
  840 MB     0%   39020  node next-server.js       from claude e4a90b72 (exited)  t9        ~/work/shop
  420 MB     6%   40112  claude                    is an agent                    t12k      ~/work/lamp-scene
```

A real run also prints a short summary under the table.

**2. Ask about one of them,** by name or process id.

```sh
whostarted blender
```

**3. Find what was left behind** by agents that have since exited.

```sh
whostarted --leftovers
```

**4. Stop one.** It shows you the process first and waits for you to type `yes`.

```sh
whostarted stop 39020
```

Add `--json` to get the same facts in a script, or `--limit 40` for more rows.

## How it knows

```
   claude ────▶ shell ────▶ Blender
     │         (exited)        ▲
     └───── the mark stays ────┘
```

It tries three kinds of evidence, strongest first, and always tells you which one it used.

| Evidence | What it does | The answer says |
|---|---|---|
| **Parents** | Walks up the parent processes until it meets an agent | started **by** |
| **Marks** | Reads the ids left in the process's environment. They outlive the shell, and reach Mac apps launched with `open` | started **from** |
| **Process group** | Finds a mark on another process in the same group | **likely** |

If no agent turns up, it names what it can: the pane, the app at the top of the chain, or macOS. Otherwise it says **unknown**. A "likely" answer is the only guess it makes, and it is labelled as one.

## Safe to run

- It only looks. Only `stop` touches a process. Everything else reads, except `--share`, which saves a picture in the current folder.
- Stopping always asks. You give one process id and type the full word `yes` at a terminal. No flag skips the question. It checks the process is still the same one, then sends one SIGTERM. It leaves child processes alone and never forces a quit.
- Nothing leaves your Mac. It makes no network requests. From a process's environment it shows only the pane, the session, the starter's process id and the start folder. It names a process by its program and script, not its full command line, which can hold secrets.

## What did your agents leave running?

<p align="center"><img src="https://raw.githubusercontent.com/romiluz13/whostarted/main/docs/example-card.png" width="560" alt="Example card: 9 processes left behind, holding 3.1 GB"></p>

`whostarted --share` makes this card with your own numbers. It holds totals only: no names, folders, ids or commands. (This one is an example.)

## Status and limits

This is version 0.1, new and small.

- It has been used live only with Claude Code, in herdr-core. Codex, OpenCode, Gemini, Aider, Cursor Agent, Droid and Copilot are recognised by process name while they run, and those have not been tried live.
- A leftover is a process whose agent has exited. It may still be a server you want, so look before you stop it.
- Marks are inherited, so an agent inside another agent can carry the outer one's marks. A hostile process could fake them.

[All the limits, in detail](https://github.com/romiluz13/whostarted/blob/main/docs/limits.md).

To clean up in bulk, try [agentsweep](https://github.com/Nexxus67/agentsweep) (orphans linked to agents) or [mcp-reaper](https://github.com/akshay-th/mcp-reaper) (MCP servers only). Both force-quit what doesn't exit. Use `whostarted` first, to learn whose they are.

## Help make it better

The most useful thing you can send is an agent or terminal it gets wrong. [Open an issue](https://github.com/romiluz13/whostarted/issues) with what you ran and what it said, and remove any folder names you'd rather keep private.

To work on it, clone it and run `npm test` on Node 18.20 or later. The tests start and stop their own throwaway processes.

[MIT licence](https://github.com/romiluz13/whostarted/blob/main/LICENSE)
