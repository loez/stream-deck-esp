# "Run command" action

*[Português](../COMANDOS.md)*

> **Security warning.** The command runs on your computer, with your permissions, with no window and no prompt. Turn it on only if you know the commands on all your buttons, and do not import a backup with commands you do not understand. The command text is included in backups, **even in the one without secrets**: do not type passwords in a command (use a script) and check before sharing.

It is **off** by default. Turn it on in Settings > Board and screen > "allow running commands". The permission stays on this computer only: it is not part of backups or profiles and only the machine itself can change it. While off, a tap (and also hold, sequence, knob and the test button) shows an error and nothing runs.

| Field | What it does |
| --- | --- |
| Command on press | required, one line |
| Command on release | optional. On the N4 and D200 it runs when the key is released; on the ESP board, the test button and other taps with no "release", right after the press command (waiting up to 5 s for it) |
| Write the output to a file | optional; full path or starting with `~/`. Writes (overwrites) the output and errors of the press command when it finishes |
| Show on the key | the output becomes the key text (up to 8 lines of 60 characters; what fits is shown, at a size that fits), until the next run or an app restart |

- **Shell:** macOS and Linux use your login shell (`-lc`); Windows uses `cmd.exe` (`.bat` and `.ps1` can be called by path; quote it if it has spaces). It starts in your user folder. There is no keyboard input: a command that asks something gets no answer.
- **Windows:** a path with spaces needs quotes, for example `"C:\Program Files\...\program.exe"`.
- **Knob rotation (MiraBox N4 Pro):** choose "Run command" under "On rotate". `%d` becomes the signed number of steps (negative = counterclockwise), for example `my-script %d`; in rotation commands every `%d` is replaced (except cmd variables such as `%date%`). When turning fast, the steps add up while the previous command runs, and only one process per knob runs at a time. This also applies to "Run command" on one of the directions.
- **Hold action (600 ms):** if the button has one, a short tap runs "press" and "release" when you let go; holding runs only the hold action (and its "release" when the key is let go).
- **Sequence:** the step waits for the command to finish; it has no "release" or key text.
- **Limits:** the tap waits 1.2 s and the command keeps running; after 10 minutes it is stopped (noted in the log and, if enabled, on the key); at most 4 at once; up to 256 KB of output is kept.
- A board in **standalone mode** never runs commands.

---
The idea follows the "Run Command" action of [OpenDeck](https://github.com/nekename/OpenDeck) (GPL-3.0). None of its code was copied.
