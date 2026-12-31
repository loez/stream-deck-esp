# "Run command" action

*[Português](../COMANDOS.md)*

> **Security warning.** The command runs on your computer, with your permissions, with no window and no prompt. Turn it on only if you know the commands on all your buttons, and do not import a backup with commands you do not understand. The command text is included in backups, **even in the one without secrets**: do not type passwords in a command (use a script) and check before sharing.

It is **off** by default. Turn it on in Settings > Board and screen > "allow running commands". The permission stays on this computer only: it is not part of backups or profiles and only the machine itself can change it. While off, a tap (and also hold, sequence, knob and the test button) shows an error and nothing runs. The same permission covers [opening programs and scripts](#open-file-or-folder-action).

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

## "Open file or folder" action

Opens the item with the computer's default program, like a double click. Pick it with the "Choose file…" / "Choose folder…" buttons or paste the full path (or one starting with `~/`). On Linux without `zenity`/`kdialog` you can only paste it. It works on every device, and also as a hold action, in sequences and on the sides of a knob rotation.

**When it needs "allow running commands".** Opening a program means running it, so without the permission only these open:

- ordinary folders (on macOS, packages such as `.app`, `.workflow` or `.prefPane` count as programs);
- documents in these formats: txt, md, log, csv, tsv, pdf, rtf, docx, xlsx, pptx, odt, ods, odp, png, jpg, jpeg, gif, bmp, webp, tif, tiff, heic, mp3, wav, flac, aac, ogg, m4a, mp4, m4v, mov, mkv, webm and avi.

Everything else needs the permission: programs, scripts, shortcuts (`.lnk`, `.url`, `.desktop`), installers, archives, `html`/`svg`, legacy or macro-enabled Office files, files without an extension, Finder aliases, on macOS files with their own "Open With" (e.g. open with Terminal) and text files (txt, md, log, csv, tsv) with execute permission (on FAT/exFAT and network drives that may apply to every text file) and, on Windows, network paths (`\\server\...`), which without the permission are not even looked up. The check happens on every press, on the real file (symbolic links are followed).

- The path goes straight to the system (`open`, `xdg-open`, `ShellExecute`), with no shell: spaces and special characters need no quoting and are not interpreted. You cannot pass arguments (use "Run command" for that).
- "Open" does what the system would do: on Windows a `.ps1` opens in the editor, and on Linux a script or AppImage usually is not executed. To run something, use "Run command" or "Open an application".
- **Backup:** the path is stored in the file (it may contain your user name). On import these actions are listed with the commands and removed unless you confirm. The path must exist on the computer that imported it.
- A board in standalone mode opens nothing.

---
The idea follows the "Run Command" action of [OpenDeck](https://github.com/nekename/OpenDeck) (GPL-3.0). None of its code was copied.

## Microphone mute
In the "Media and volume" group. One tap mutes, the next unmutes; it works on keys, "on hold", sequences, knob presses and strip zones. The key shows the state **read from the system** (green background and dot = live; red with a crossed-out microphone = muted; gray with no dot = could not read it), re-read every 4 s and right after a press.

What each system actually mutes:

- **macOS:** it depends on the microphone; see [Why some microphones cannot be muted on the Mac](#why-some-microphones-cannot-be-muted-on-the-mac). An app using a different microphone is not affected.
- **Linux:** a real mute on the PulseAudio/PipeWire default source. An app that picked another microphone is not affected.
- **Windows:** mutes the default capture device ("console" and "communications" roles). **Not validated on a real machine** yet.

### Why some microphones cannot be muted on the Mac
macOS has no input mute of its own: a program can only use what the device offers. The app tries, in this order:

1. **The microphone's own mute**, when the device has that control.
2. **Input volume at zero**, only if zero is silence (minimum volume of -60 dB or lower). Unmuting restores the previous volume (stored in the data folder; if unknown, it uses 75% and says so).
3. **Neither:** the key answers "macOS cannot mute this microphone" and **does not turn red**.

The third case shows up on USB headsets where "zero" is just the lowest volume. Measured example: on a Logitech G435 the input volume goes from 0 dB to -33.5 dB, with no mute control, so at zero the voice is still picked up, only quieter.

**What to do then:** use the headset's physical mute, if it has one; the call app's mute (Discord, Teams, Meet) through a shortcut or plugin; or another microphone as the default input.

- The previous volume is kept per microphone (by device name): switching the default input does not apply another one's volume. If the microphone state cannot be read, a mute request changes nothing (it never raises the volume).
- Microphones with per-channel volume only (several USB headsets) are adjusted directly through Core Audio.
- Apps with "automatically adjust microphone volume" may raise the volume again (case 2): the dot turns green when that happens.
- Cases 1 and 2 pass the automated tests but **were not checked on such a device**; case 3 was checked on the G435.

## Stopwatch and countdown
In the "Smart home" group (or "Clock / Weather" > Show). They work on keys, merged buttons, carousels, the fixed bar, N4 strip zones and knobs, and the D200 wide window.

- **Tap** starts or pauses; **hold** resets. Where there is no "hold" (carousel and N4 strip), tapping again within 2 s after pausing resets. After it finishes, a tap resets. A button that still has an earlier "on hold" action behaves the same way (holding runs that action; the page shows the field so you can remove it).
- Deleting the button, changing its action or duration, or replacing the configuration (importing a backup, deleting a page or profile) discards the countdown: it will not go off later. While a button with it exists in any profile, it still counts.
- Time comes from the computer clock: it keeps counting when you change pages or profiles. **Closing the app resets everything.** Not available in standalone mode (without the computer).
- A countdown goes from 1 s to 24 h. When done, the button blinks red for 1 minute (then stays red) and the computer gives a sound warning (can be turned off per button): a notification on macOS; `notify-send` and `paplay`, when present, on Linux; sound only on Windows.
- The image changes once a second. N4 and D200 follow second by second; the ESP/P4 board **polls every 1.5 s over Wi-Fi**, so seconds may jump by two (every 0.6 s over the cable). No new firmware needed.

## Toggle with icon and title per state
Each state can be a single step or a **Sequence of steps** (with "Wait" and "keep going if a step fails"), for example "start meeting" and "end meeting". The sequence runs in the background; until it finishes, a new tap is refused, and if it fails halfway the button goes back to the previous state. Steps that toggle (mute, play/pause) can get out of sync, because the button only remembers the last tap.

In "Multiple actions" with the **Toggle** mode, each step can have its own **title**, **icon** (from the local pack) and **background color**. The button shows those of the step the **next tap** will run (e.g. step 1 "Turn on", step 2 "Turn off"). Anything left empty uses the button's. A state icon takes precedence over an image uploaded to the button.

- The state is what the app remembers, not a reading of the device or program being controlled: if it is switched some other way, the button shows the wrong one (one tap fixes it). For real state use the actions that read the system (mute, microphone mute, Home Assistant).
- A failing step does not change the state. It goes back to the 1st step when the app restarts, when the steps are edited or on a copy of the button; moving the button takes the state along. Editing only the button title or color does not reset it.

## Design decisions for these features, and why

| Decision | Reason |
|---|---|
| Without "allow running commands", only ordinary folders and a list of document types open | Opening a program runs it. A list of what is allowed is safer than a list of what is not |
| On macOS, a text file with execute permission, or any file with its own "Open with", needs the permission even if it looks like a document (on a USB stick or network disk this may affect all text files) | The system could open it in a program that runs it |
| On Windows, a `\\server\...` path is not even looked at without the permission. **Limit:** a network drive mapped to a letter (e.g. `Z:`) is not recognized as network | Looking at the path already hands credentials to the server |
| `win`/`super` is a new modifier; `cmd` behaves as before (Cmd on the Mac, Ctrl elsewhere) | No saved shortcut changes meaning. Ones recorded earlier with the Windows key must be recorded again |
| The microphone only shows as muted when silence is guaranteed; otherwise the app says it cannot | Showing "muted" while the microphone picks up sound is a privacy risk |
| A stopwatch with an "on hold" action keeps the action; to reset, pause and tap again within 2 s | Do not change what the person configured |
| "Toggle" shows the step the **next tap** will run, and keeps the state only while the app is open | The key says what will happen; the app does not read the controlled device |
| Pasting replaces the target entirely, after confirmation; what the target does not support is removed with a warning | Avoid a mixed button or something silently dropped |

### 1.12.0 decisions

| Decision | Reason |
|---|---|
| Updates install only on a click; the automatic check can be turned off | Replacing the program unasked would take control away from the person |
| Only this repository's package is accepted, over HTTPS, with the SHA-256 GitHub publishes (and the signature on the Mac) | Protects against a corrupted or swapped download. Not against a compromised repository or account: packages have no developer certificate |
| The swap happens with the app closed, keeping the current version; in non-standard setups (no write access, source code, folder with other files) it only notifies | A failed update must not leave the person without the app or delete their files |
| The page, local API, plugin WebSocket and pairing from this computer are only for the account running the app | The local address is shared by every account on the computer |
| If the system cannot identify the account, access stays as before, with a log warning | Locking the owner out of their own page would be worse |
| API, CLI and MCP have their own token and do not edit buttons, run command buttons or read secrets | A script or assistant should not gain the power to run anything |
| Plugins only get events they declare; from an app only its identifier and name, never the window title | Collect the minimum; with no one interested, nothing is queried |
| The OBS plugin uses the official protocol (obs-websocket 5); the password stays in local settings, out of backups | No dependency on a vendor plugin, and the password is not spread around |
| GIFs on the D200H use few frames and keys and stop on touch, lock and sleep | Every frame is an upload over the same cable that carries the key presses |
| Title color or size on the ESP is drawn into the image by the server | Works without new firmware |
| "Toggle" between sequences runs in the background, refuses a new tap until done and reverts the state on failure | The board does not wait long for a reply, and the key must not show what did not happen |
| Turning the ESP off when idle is disabled by default ("never") and done by the server | Updating changes nothing; no firmware needed |
| Port in use: the app warns and does not switch ports by itself | The board and saved addresses expect 8765; the known case is another program (a vendor's OBS plugin) the person can close or reconfigure |
