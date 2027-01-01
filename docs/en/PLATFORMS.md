# Platforms: macOS, Windows and Linux

*[Português](../PLATAFORMAS.md)*

The server, the configuration page, the plugin host, rendering and the firmware are the same on all three systems. What differs lives in **`node/src/platform/`**
(`mac.ts`, `win.ts`, `linux.ts`; `index.ts` picks one by system, and `DECK_PLATFORM=darwin|win32|linux` forces one, used by the tests).
No other file calls `open`, `osascript`, `xdotool`, etc.: everything goes through `platform.*`.

| Feature | macOS | Windows | Linux |
|---|---|---|---|
| Open / close an app | `open`, `osascript` | `Start-Process`, `CloseMainWindow` (PowerShell) | `gio launch`/`gtk-launch` (.desktop), `pkill -x` |
| Open a website | `open` | `Start-Process` | `xdg-open` |
| Keyboard shortcut | System Events (needs **Accessibility**) | `SendKeys` | `xdotool key` (X11/XWayland); `wtype` or `ydotool` (Wayland) |
| Type text | pastes with Cmd+V | pastes with Ctrl+V | `xdotool type` (X11/XWayland); `wtype` or `ydotool` (Wayland) |
| Media / volume | see the table below | `keybd_event` | `playerctl`, `pactl`/`wpctl`; fallback: XF86 keys via `xdotool` |
| Monitor brightness (media action) | brightness key codes | WMI (laptop built-in screens only) | `brightnessctl` |
| Focused app (page switching) | `lsappinfo` | `GetForegroundWindow` (a resident PowerShell) | `xdotool` (X11/XWayland); `kdotool` (KDE), `hyprctl` (Hyprland) or `swaymsg` (Sway) on Wayland |
| App list and icons | `/Applications`, `plutil`, JXA, `sips` | Start Menu shortcuts (.lnk), `System.Drawing` | `.desktop` files and the active icon theme (inherited up to `hicolor`) |
| Pick a folder / .zip | `osascript` | Windows Forms dialogs | `zenity` or `kdialog` (otherwise paste the path) |
| Open a plugin .zip | `ditto` (fallback: JS) | plain JS | plain JS |
| Import from Ulanzi Studio | `~/Library/Application Support/Ulanzi/...` | `%APPDATA%\Ulanzi\...` | (does not exist) |
| mDNS announcement for the board | `dns-sd` (in the app) | `bonjour-service` (JS, in the server) | `bonjour-service` (JS, in the server) |
| Resource monitor: computer GPU, network and battery (CPU, RAM and disk come from Node) | `ioreg`, `netstat`, `pmset` | Windows performance counters, `Get-NetAdapterStatistics`, `Win32_Battery` (PowerShell) | `nvidia-smi` or `/sys/class/drm` (AMD), `/proc/net/dev`, `/sys/class/power_supply` |
| Battery, brightness and screen-off **of the board** | same | same | same |
| [Open file or folder](COMMANDS.md#open-file-or-folder-action) | `open` | `ShellExecute` (PowerShell) | `xdg-open` |
| [Run command](COMMANDS.md) | login shell (`-lc`) | `cmd.exe` (`.ps1` through PowerShell) | login shell (`-lc`) |

**"Cmd" becomes Ctrl** outside the Mac (`cmd+c` copies on all three). `option` becomes Alt.

**Windows / Super key** (Windows and Linux): the `win` (or `super`) modifier, distinct from `cmd`; `win+d` sends Win+D. Because the system often takes these shortcuts before they reach the page, press only the other key and tick "with the Windows key" (or "Super"). Shortcuts recorded with that key in earlier versions were saved as `cmd` and still send Ctrl (they cannot be told apart from shortcuts made on a Mac): record them again. macOS has no such key and refuses the shortcut with a message. Windows ignores Win+L and Ctrl+Alt+Del sent by programs. Earlier app versions do not understand `win` in a backup.

## What to install
- **Windows:** nothing (PowerShell 5.1 ships with the system). The firewall asks once whether the app may use private networks: allow it (the board needs it).
- **Linux:** `xdotool` (X11/XWayland), `playerctl` and `pactl` (media/volume; `wpctl` works on PipeWire), `brightnessctl` (brightness), `zenity` or `kdialog` (folder picker), `xdg-utils`, `dbus-monitor` (`dbus`, to turn off N4/D200 on screen lock).
  On **Wayland**: for shortcuts and typing text, use `wtype` (Sway, Hyprland and wlroots compositors) or `ydotool` with `ydotoold` running (works everywhere, including **KDE Plasma** and **GNOME**, which do not implement `wtype`'s virtual-keyboard protocol). For automatic page switching by focused app, use `kdotool` (KDE Plasma), `hyprctl` (Hyprland) or `swaymsg` (Sway). **GNOME on Wayland has no** automatic switching by focused app (none of these tools works there). When neither `wtype` nor `ydotool` is installed, it falls back to `xdotool` (XWayland windows only).
  **Partially tested:** `ydotool` (shortcuts) and `kdotool` (focused app) were tested by a contributor on Manjaro / KDE Plasma Wayland with a D200; `wtype`, Hyprland, Sway and GNOME have not been confirmed on a real machine yet. On KDE/GNOME, text with accents or emoji is pasted with Ctrl+V: install `wl-clipboard` (it does not work in terminals, which paste with Ctrl+Shift+V; non-text clipboard content is lost). `ydotool` assumes a US keyboard: on ABNT2 and other layouts punctuation (and letters, on layouts such as AZERTY) may come out wrong.
  On Linux, "close app" for a shortcut that runs through an interpreter (Python, Java...) ends only that program's process; when the process cannot be identified (e.g. `sh -c`, `snap run`), the action refuses and says so.
  The tray icon needs an AppIndicator extension on GNOME. Avahi (`avahi-daemon`) helps mDNS but is not required.
- **macOS:** Accessibility permission (shortcuts, typing, media) and Local Network, as before.
- **macOS and Windows, typing text:** the clipboard is used to type and then restored **only when it held text**: a copied image or file is lost.

When a tool is missing, the button shows a message like `install xdotool ...` instead of failing silently.

## MiraBox N4 Pro per system
| | macOS | Windows | Linux |
|---|---|---|---|
| Use with the device | tested | **not tested** | **not tested** |
| USB access | Input Monitoring, if the app cannot open it | nothing to install (expected) | udev rules `tools/99-mirabox.rules` (N4) and `tools/70-ulanzi-d200.rules` (D200): [how to install](INSTALL.md#linux-usb-permission-for-the-n4-pro-and-the-d200) |
| Off when the computer sleeps | tested | implemented, not tested | implemented, not tested |
| Off when the screen is locked | tested | implemented, not tested | via D-Bus (`dbus-monitor` / `ScreenSaver`: KDE, GNOME, Cinnamon, MATE, XFCE) — tested on KDE Plasma Wayland (D200); other desktops not tested |

Turning off on sleep and lock needs the desktop app. See [N4PRO.md](N4PRO.md).

## While the computer is locked: turn off or screensaver
Under Settings > Board and screen > **When the computer is locked** you choose, for each device (on ESP boards, per screen size):

| Option | ESP boards | N4 Pro and D200 |
|---|---|---|
| Keep the screen as it is | **default**: the page stays on screen | not available |
| Turn the screen off | the page is removed and the screen goes dark (a touch only shows the "Locked" notice) | **default** |
| Screensaver (photo frame) | full screen | N4: the image is split across keys and strip, with the clock and "Locked" at the two ends of the strip. D200: split across the 13 keys, with clock and "Locked" in the wide window |

Updating changes nothing until you change the option.

**Screensaver.** Up to 12 images (JPEG or PNG; a GIF shows its first frame; up to 25 MB each), rotating every 15 s to 1 h. Clock and date are optional; the "Locked" notice is always shown. With no image, a built-in design with clock and padlock is used. It has its own brightness (40% by default) and "turn off after" (never by default). The clock is redrawn once a minute and, against burn-in, texts shift a few pixels every minute and the image every 10 minutes. Settings and images are included in the device backup and come back when you import by **replacing** the profile.

**Nothing runs.** With "turn off" or "screensaver", keys, touches, knobs and sliders are ignored, and button names, icons, alerts and meters are not sent to the device.

### When the computer sleeps
Just below, under **When the computer goes to sleep**, there are separate settings, independent from the lock ones:

| Option | ESP boards | N4 Pro and D200 |
|---|---|---|
| Turn the screen off | **default** | always (only option) |
| Keep the screen as it is | what was on screen when the computer went to sleep stays | not available |
| Screensaver (still picture) | one picture of yours (or a "Sleeping" notice), with its own brightness; no rotation, clock or date | not available |

While the computer sleeps this setting applies, whatever the lock one is; waking up still locked brings the lock one back. This is about the whole computer going to sleep: **turning off only the monitor does not count**. If you update, or import an old backup, you get "Turn the screen off". **Exception:** on an ESP board with standalone mode on, until you pick a sleep option, "Keep standalone mode as before" applies: as before, the board switches to it and shows the clock.

**Limits.** A sleeping computer redraws nothing, so the picture is still. The ESP board is the one that polls the computer: if the computer falls asleep before the board receives the instruction or the picture, what was there stays (or the board turns off under the dropped-connection rule below). With standalone mode on, "keep" and "screensaver" last only a few seconds: the board switches to standalone mode. The N4 Pro and the D200 cannot hold a picture without an awake computer (they go back to their own screen or turn off). Sleep on the ESP board has **not been checked** on a device.

**When the computer sleeps, the program closes or the connection drops:**
- N4 and D200: the screen goes off on sleep, as before; waking up still locked brings the screensaver back. With the program closed, the device returns to the maker's screen.
- ESP boards with standalone mode on: the board takes over as usual (clock and smart home buttons run by the board itself, **unaware of the lock**). If it had already received the instruction to turn off, it stays dark until touched.
- ESP boards without standalone mode: with the new firmware the screen goes off a few seconds after losing the computer (a touch wakes it). With older firmware the last picture stays on screen; on sleep with "Keep the screen as it is", the lock screen is sent without the clock, so no frozen time remains.

**Needs the desktop app** (macOS, Windows or Linux; on Linux through `dbus-monitor`, tested by a contributor on KDE, other desktops untested). Running the server alone, the lock is not detected, the options are hidden and taps keep running actions: if someone can reach the device while you are away, unplug it or close the program.

In "keep" mode, taps on ESP boards are also **ignored** while locked (the board shows the red border). To use the board while the computer is locked, turn off "ignore the board while the computer screen is locked".

Neither the screensaver nor "turn off" needs new firmware; only the automatic turn-off on losing the computer (above) does.

One exception, on the 7" board (JC1060P470C): with firmware **up to the 1.10.0 one**, the full-screen image over the cable can take 20 s or more, showing a grey screen, especially with photos. [Flash the firmware](FIRMWARE.md) of 1.11.0 or later.

## 1.12.0 features per system
| | macOS | Windows | Linux |
|---|---|---|---|
| [In-app update](INSTALL.md#updates) | checked (test server) | checked (test server) | automated tests only |
| [Local access per account](../../SECURITY.md#local-accounts) (how it identifies) | `lsof`; second account not tested on a real machine | PowerShell; second account checked before the last fixes | `/proc/net/tcp`; two users in a container only |
| [Events for plugins](PLUGIN-PROTOCOL.md) | automated tests only | not tested on a real machine | automated tests only; GNOME Wayland is limited |
| [OBS plugin](../../plugins-proprios/obs.deckplugin/README.en.md) | checked with a real OBS | not tested | not tested |

"Checked" = by the author, on 31 December 2026.

## Running and packaging
- Server alone: `node/iniciar.sh` (macOS/Linux) or `node\iniciar.cmd` (Windows); or `cd node && npm ci && npm start`.
- App (tray): `cd app && npm ci && npm run dist` packages **for the system it runs on** (output in `app/dist/`). Native modules (`@napi-rs/canvas`) belong to the system that ran `npm ci`, so each system's package is built on it (CI does this: `.github/workflows/ci.yml`).
- App data: `app.getPath('userData')` (macOS `~/Library/Application Support/Stream Deck ESP`, Windows `%APPDATA%\Stream Deck ESP`, Linux `~/.config/Stream Deck ESP`).
- Icons: `npm run icon` generates `.icns` (macOS only), `.ico` and `.png`; the generated files are versioned in `app/build/`.

## Tests
- `npm test` (development machine, on a Mac): everything.
- `npm run test:ci`: the portable set (runs on macOS, Windows and Linux; `test/darwin.env` forces `DECK_PLATFORM=darwin` to check the macOS commands on any machine).
- `npm run test:platform`: the system layer (shortcuts, `.desktop`, PowerShell scripts without injection, commands generated for the three systems).

## Validation status
- macOS: this is where the project is developed and tested; what still needs checking on a device is listed in [DEVICES.md](DEVICES.md).
- Linux: server and tests (`test:ci`) in CI and in a Linux container; app packaging checked on both. On a real desktop, tested by a contributor on **Manjaro / KDE Plasma Wayland** with an **Ulanzi D200**: packaged app, XDG autostart (`--hidden`), active icon theme, udev rule, shortcuts (`ydotool`), focused app (`kdotool`), run command, D-Bus screen lock, native plugins and resource monitor (except battery, tested on a desktop PC). Other Linux desktops (GNOME, X11, Hyprland, Sway) and sleep/resume have not been tested on a real machine yet.
- Windows: server, tests (`test:ci`) and app packaging pass on the CI Windows runner (CI found and fixed a real bug: the `.git` filter in plugin import only understood `/`).
  The PowerShell scripts were checked by the PowerShell parser, but **shortcuts, media, focused-app switching and the Start Menu app list have not been exercised on a real Windows machine yet**: test them before relying on them.

### Media and volume buttons (validation per system)
| Button | macOS | Linux | Windows |
|---|---|---|---|
| Volume +, Volume -, Mute | AppleScript (the simulated HID key is ignored by recent macOS) — **validated on a real machine** | `pactl`/`wpctl` — **validated in CI and Docker with real PulseAudio** (`test/linux-media.ts`) | `keybd_event` — CI checks PowerShell accepts it (`test/windows-media.ts`); **effect not measured** |
| Play/Pause, Next, Previous | straight to Spotify/Music (AppleScript) — **validated** | `playerctl` (MPRIS) — **validated** with a fake player (`test/linux/mpris_mock.py`) | `keybd_event` — accepted by PowerShell; effect not measured |
| Brightness + / - | key codes 144/145 — built-in/Apple displays only; **an external monitor (e.g. on a Mac mini) does not respond** | `brightnessctl` — built-in screen only | WMI — built-in screen only |
| Now playing (cover/title) | Spotify/Music — **validated** | `playerctl` — **validated** (cover by http/file URL) | Windows media sessions (SMTC, via PowerShell/WinRT): Spotify, browser, Groove, VLC… — CI checks the API responds and the parser (accents/emoji/embedded cover); **reading a real track has not been proven** (the runner cannot create a media session) |
| Mute button with state | `output muted` — validated | `pactl get-sink-mute` — validated | `IAudioEndpointVolume.GetMute` — compiles and responds in CI (no sound card: null); real effect not measured |
| Microphone mute (with state) | uses the device mute; without one, sets the **input volume** to zero and restores it, only when zero is silence; otherwise says it cannot. Checked on a USB headset that still picks up sound at zero (refuses); the other two cases with a simulation only | real mute on the default source (`pactl set-source-mute`, or `wpctl`) — validated in Docker with a real PulseAudio and a virtual microphone (`test/linux-mic.ts`) | Core Audio, default capture device of the console and communications roles — **not validated on a real machine** |

Run the Linux validation on your machine (needs Docker): `cd node && bash test/linux/rodar-docker.sh`.

**Manual test script for Windows** (≈2 min, on a real machine with sound): (1) create Volume +, Volume -, Mute, Play/Pause, Next and Previous buttons; (2) with music playing in any player, tap each one on the page and check the effect; (3) create a "Now playing" button (Information group) while music plays in Spotify/browser: it should show cover, title and artist (the cover may take one track to appear); (4) tap the Mute button and check the red dot. If any fails, note which one and your Windows version.
