# What whostarted cannot know

## Finding the starter

- macOS hides the environment of its own programs, such as `/bin/sleep`. Those can end up "likely" or "unknown".
- Marks show inheritance. If an agent runs inside another agent, or opens a tmux server you later type in, a process can carry the outer agent's marks. That is why the answer says "from", not "by".
- Some servers overwrite their own marks. If the parent is still alive, its marks are used instead.
- Marks are evidence, not proof. A hostile process can fake them.
- Only Claude Code in herdr-core has been tested live. Codex, OpenCode, Gemini, Aider, Cursor Agent, Droid and Copilot are recognised by process name while they run. Once they exit, their processes show as "unknown" or by pane.

## Leftovers

A process is a leftover when the agent process recorded in its marks has exited, and there is no sign that the session is open elsewhere.

When whostarted can't tell, it says "unsure". That includes work inside a terminal or app that an agent opened, because a person may have typed it. It can only do this while it sees that terminal. Once the terminal has quit, or if whostarted doesn't recognise it, work you left running from there can still be listed as a leftover.

## Memory figures

- Memory is the `MEM` figure from `top`. If `top` takes longer than 8 seconds, every row falls back to resident size (RSS), and the header says `RSS`.
- `stop` always shows RSS, because it is quicker. RSS leaves out compressed memory, so it can be much lower.

## Narrow windows

Under 104 columns the table leaves out CPU and shortens the session. Under 80 it also leaves out the folder, and in very narrow windows the pane.
