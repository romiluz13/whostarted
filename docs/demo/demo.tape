# Records docs/demo.gif and docs/demo-still.png. The agent is a stand-in; every line of output is the real tool's.
# Run from the repository root, with whostarted on PATH and DEMO_HOME an exported, empty folder.
# node docs/demo/stage.mjs "$DEMO_HOME"
# sed "s/SERVER_PID/$(cat "$DEMO_HOME/server.pid")/" docs/demo/demo.tape | vhs
Output docs/demo.gif
Set Shell bash
Set FontFamily "Menlo"
Set FontSize 21
Set Width 1200
Set Height 420
Set Padding 28
Set Margin 24
Set MarginFill "#F5B5C4"
Set BorderRadius 10
Set TypingSpeed 45ms
Set Theme { "name": "tag", "black": "#2A0F33", "red": "#FF6B85", "green": "#F5B5C4", "yellow": "#FFD9A0", "blue": "#D9B3C6", "magenta": "#F5B5C4", "cyan": "#FBE9EE", "white": "#FBE9EE", "brightBlack": "#A98BB0", "brightRed": "#FF6B85", "brightGreen": "#F5B5C4", "brightYellow": "#FFD9A0", "brightBlue": "#D9B3C6", "brightMagenta": "#F5B5C4", "brightCyan": "#FFFFFF", "brightWhite": "#FFFFFF", "background": "#2A0F33", "foreground": "#FBE9EE", "selection": "#5A3565", "cursor": "#E0183F" }

Hide
Type `export HOME="$DEMO_HOME" PS1='\[\e[1;35m\]$\[\e[0m\] '; cd "$HOME"; clear`
Enter
Sleep 1s

# A run off camera first, so that the opening frame already shows the answer.
Type "whostarted lamp-server"
Enter
Wait+Screen@30s /how we know[^\n]*\n+\$/
Show
Sleep 2s
Screenshot docs/demo-still.png
Sleep 1s
Hide
Ctrl+L
Sleep 500ms
Show

Type "whostarted lamp-server"
Enter
Wait+Screen@30s /how we know[^\n]*\n+\$/
Sleep 3s

Type "# now that Claude session closes"
Enter
Sleep 1500ms
Hide
Type `kill $(cat agent.pid)`
Enter
Sleep 1s
Ctrl+L
Show
Type "whostarted lamp-server"
Enter
Wait+Screen@30s /how we know[^\n]*\n+\$/
Sleep 3s

Ctrl+L
Type "whostarted stop SERVER_PID"
Enter
Wait+Screen@30s /yes/
Sleep 1500ms
Type "yes"
Enter
Sleep 3s
