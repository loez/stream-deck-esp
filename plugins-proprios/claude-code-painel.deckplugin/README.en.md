# Claude Code Panel

One key per [Claude Code](https://code.claude.com) session showing its live state, using the [official hooks](https://code.claude.com/docs/en/hooks). Unofficial project, not affiliated with Anthropic. [Português](README.md).

**Display only.** No button approves, denies or sends anything to Claude Code: you answer in the terminal (or editor) as usual.

The key labels follow the app language.

| On the key | Meaning |
|---|---|
| WORKING (or the minutes) | Claude is answering or using tools |
| PERMISSION, QUESTION or SEE PLAN (yellow, blinking) | waiting for you |
| DONE (green) | finished and you have not seen it yet |
| IDLE (grey) | nothing going on |
| ERROR (red) | the answer stopped on an API error |

| Button | Press | Knob (N4 Pro) |
|---|---|---|
| **Claude Code: session** | selects the session and shows the detail; marks a finished one as seen. **Hold** (0.8 s) removes it from the panel | - |
| **Claude Code: selected session** | on a key, goes to the next session | turn to switch sessions; press to jump to the one waiting for you |
| **Claude Code: summary** | jumps to the next session waiting for you | - |

**Hold** needs the device to report press and release (the N4 Pro does); where it does not work, use **Forget all sessions** in the button settings or wait for the expiry.

Without knobs (D200H and ESP32 boards), pressing **selected session** replaces turning and pressing **summary** replaces pressing the knob.

Session keys set to **Automatic** follow the order the sessions started, left to right and top to bottom; the last one shows `+N` when there are more sessions than keys. Two devices with keys in the same positions show the same sessions. To pin one, pick the session number in the button settings.

## Install
In the app: **Settings > Third-party plugins > Install from GitHub** and paste:

```
https://github.com/loez/stream-deck-esp/tree/main/plugins-proprios/claude-code-painel.deckplugin
```

## Install the hooks
The plugin changes nothing in Claude Code by itself. Drag a button onto the grid, open its settings and:

- click **Install hooks** (twice, to confirm); or
- open **I would rather paste it myself** and merge the snippet into your `~/.claude/settings.json`.

The button keeps a copy of the previous file (`settings.json.backup-claude-painel-<date>`, same folder), adds only the panel entries and refuses a file that is not valid JSON. **Remove hooks** takes out only those entries. After installing, start a new Claude Code session (or check `/hooks`). Each session only shows up on the panel after its first event (for instance, your next message).

**Before uninstalling the plugin, click Remove hooks** and, if you wish, delete the `~/.stream-deck-claude-painel` folder.

## Privacy and security
- Hooks hand the local program commands, paths and text. It stores **only**: the project folder name, the state, the name of the tool asking for permission and timestamps. Commands, arguments, full paths, prompts, answers and transcripts are neither saved nor logged. The session id becomes a hash in the file name.
- The channel is a folder in your home (`~/.stream-deck-claude-painel`, your user only: `0700`; on Windows your profile protection applies). There is no network port.
- A closed app delays nothing: the hook just writes a file and exits. The hooks are asynchronous (except the session end one, which is quick), always exit with code 0 and print nothing, so they cannot approve or deny.
- You can hide project names (handy in meetings or streams).
- To tell whether the hooks are installed, the plugin reads `settings.json` while the button settings are open; its content does not leave the plugin.

## How the hooks run
With Node installed (18 or newer, in the usual places) the hook uses it. Otherwise it uses the app's own program in Node mode; **on Windows that second path needs Git for Windows**. If the app or Node moves, the button settings show "Incomplete or outdated": click **Install hooks** again.

## Limits
- After you approve a request, the key only goes back to "working" when the tool finishes (there is no "approved" hook).
- A terminal killed by force reports no end: hold the key, use **Forget all sessions** or wait for the expiry (12 h).
- Only sessions running on this computer under this user. Cloud, SSH or WSL sessions (with the app on Windows) do not show up.
- Some events (`Interrupt`) need a recent Claude Code (2.1.335 or newer).
- Company policy (`allowManagedHooksOnly`) or `disableAllHooks` prevent the hooks from running.

## Tested on
Checked by the author on 31 December 2026, on macOS, on the MiraBox N4 Pro, with the hooks installed in the real Claude Code. There are also automated tests with a fake host, simulated hook events and a fake `settings.json` (`node node/test/plugin-claude-code-painel.ts`). **Not tested yet:** D200H, ESP32, Windows and Linux.
