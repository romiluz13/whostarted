# whostarted

**Blender is using 10 GB. Which of your coding agents started it?**

```console
$ npx whostarted blender
Blender  10.2 GB  84% cpu  pid 41877
  started from  claude session 7c1e41d0-5b1f-4e0a-9c55-2f6d8a1b3c90 (pid 40112)
  status        still running
  pane          t12k (herdr-core)
  folder        ~/work/lamp-scene
  how we know   inherited mark in its environment
```

Coding agents start dev servers, browsers, builds and apps. The shell in between exits, and the process list no longer says whose they are. `whostarted` finds the agent, session, terminal pane and folder behind each process.

It needs macOS and Node 18 or later. It has no dependencies.

## Use it

| Command | What it does |
|---|---|
| `whostarted` | Lists the processes using the most memory, and who started each |
| `whostarted blender` | Explains one process, by name or process id |
| `whostarted --leftovers` | Lists only processes whose agent has exited |
| `whostarted stop 4242` | Shows the process, asks, then stops that one |
| `whostarted --share` | Saves a picture with totals only |
| `whostarted --json` | Gives the same facts to a script |

```console
$ whostarted
  MEMORY    CPU     PID  PROCESS                   STARTED BY                  PANE      FOLDER
 10.2 GB    84%   41877  Blender                   claude 7c1e41d0             t12k      ~/work/lamp-scene
  1.9 GB     4%     500  firefox                   unknown                     -         /
  1.3 GB    12%   42003  node vite.js              claude 7c1e41d0             t12k      ~/work/lamp-scene/site
  922 MB     2%     510  plugin-container          firefox                     -         /
  840 MB     0%   39020  node next-server.js       claude e4a90b72 (exited)    t9        ~/work/shop
  420 MB     6%   40112  claude                    is an agent                 t12k      ~/work/lamp-scene
```

The examples use invented data.

## How it knows

It tries three kinds of evidence, strongest first, and tells you which one it used.

1. **Parents.** It walks up the parent processes until it meets an agent. The answer says "started by".
2. **Marks.** Claude Code leaves its process id and session id in the environment of what it runs, and terminals leave a pane id. These survive after the shell exits, and in Mac apps launched with `open`. If a server has overwritten its own marks, a living parent's marks are used. The answer says "started from", because marks are inherited.
3. **Process group.** If macOS hides a process's environment, another process in its group may still carry the mark. The answer says "likely".

If none of these works, it says "unknown".

## Leftovers

A process is a leftover only when the agent process recorded in its marks has exited, and we see no sign that the session is open elsewhere. If that can't be shown, the status is "unsure". A leftover may still be something you want, such as a server you meant to keep.

## Stopping is careful

- Only `stop` changes anything. Everything else just reads.
- It takes one process id, shows what it is, and needs the full word `yes` typed at a terminal. There is no flag to skip the question.
- It checks that the process is still the same one, then sends one SIGTERM to it. It never signals children or groups, and never forces a process to quit.

## Share what your agents left behind

![Example card: 9 processes left behind, holding 3.1 GB](docs/example-card.png)

`whostarted --share` saves this picture and prints one line of text. Both hold totals only: no names, folders, ids or commands.

## Privacy

It makes no network requests. It reads environments to find a short list of names, and prints only the pane, session, starter process id and start folder. Other values are never shown or saved.

## What it cannot know

- macOS hides the environment of its own programs, such as `/bin/sleep`. Those can end up "likely" or "unknown".
- Marks show inheritance. If an agent runs inside another agent, or opens a tmux server you later type in, a process can carry the outer agent's marks.
- Marks are evidence, not proof. A hostile process can fake them.
- Only Claude Code in herdr-core has been tested live. Codex, OpenCode, Gemini, Aider, Cursor Agent, Droid and Copilot are recognised by process name while they run. Once they exit, their processes show as "unknown" or by pane.
- Memory is the `MEM` figure from `top`. If `top` takes longer than 8 seconds, every row falls back to resident size (RSS), and the header says `RSS`.

## Similar tools

[agentsweep](https://github.com/Nexxus67/agentsweep) and [mcp-reaper](https://github.com/akshay-th/mcp-reaper) find and stop orphaned agent processes and MCP servers, and can do it in bulk. Use them to clean up. Use `whostarted` to find out whose process it is first.

## Develop

```sh
npm test
```

The tests start and stop their own throwaway processes. MIT licence.
