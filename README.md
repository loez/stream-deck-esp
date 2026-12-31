# Stream Deck ESP

**A macro deck for ESP32 touch boards (S3 and P4) and for USB decks (MiraBox N4 Pro, Ulanzi D200/D200H), controlled by your own computer (macOS, Windows or Linux).**
Tap a button on the little screen and your computer opens an app, sends a shortcut, changes the volume, calls a webhook, toggles a Home Assistant light… no cloud, no account.

*[Leia em português](README.pt-BR.md)*

> Independent community project. Not affiliated with, endorsed or sponsored by Elgato, Corsair, Ulanzi or MiraBox (see [NOTICE.md](NOTICE.md)).

## What it does
- **Title at the top or bottom** of each button (bottom by default); the `Delete` key clears the selected button, like the trash icon.
- **Buttons with image and name**, in a grid from 2×2 up to 8×6 (what fits depends on the screen size, so fingers can hit them). Buttons can be merged into bigger ones and can show animated GIFs (up to 10 MB, 2048×2048 pixels, 600 frames and 100 million pixels across all frames).
- **Large screens (7", up to 48 buttons):** a fixed bar shown on every page, ready-made blocks (clock, weather, now playing, resource monitor, per-app audio mixer), page templates and shortcut profiles for VS Code, Figma, Photoshop, Premiere and Chrome ([details](docs/en/LARGE-SCREEN.md)).
- **Profiles per board:** each screen size uses its own profile (pages and grid). When you swap boards the server builds a copy with the buttons repositioned, and warns if they do not fit ([details](docs/en/PROFILES.md)). Backup import follows the same rule.
- **Pages and folders**, with next/previous/home/back/go-to buttons; the page can switch **automatically with the focused app**.
- **Actions:** open/close an app, open a URL, keyboard shortcut, type text, media keys & volume, multi-action sequences (in order, all at once, cycle, random), webhook, Home Assistant, MQTT.
- **Open file or folder** with the default program (programs and scripts need the same permission as "Run command").
- **Microphone mute** with the real state on the key, **stopwatch and countdown**, **toggle** buttons with their own icon and title per state ([details](docs/en/COMMANDS.md)), and **copy/duplicate** of buttons and pages ([details](docs/en/PROFILES.md)).
- **Run command** (off by default, macOS/Windows/Linux): see [docs/en/COMMANDS.md](docs/en/COMMANDS.md).
- **On the board:** hold a button for an alternate action; swipe sideways to change page; sliders (volume).
- **Background behind the buttons:** one image per page or for all pages, shown inside the buttons; on the MiraBox N4 Pro, image, GIF or video as a single picture behind keys and strip. Each button on ESP boards and the D200 can also have its own image.
- **Widgets:** clock, weather, now playing (cover, title, artist), resource monitor (CPU, GPU, RAM, disk, network and battery). Buttons can show state (light on/off, muted).
- **Carousel (optional):** one button cycles through 2 to 8 widgets, monitors or plugins, on tap, on hold or on a timer ([details](docs/en/CAROUSEL.md)).
- **Offline icon library:** ~2,100 interface icons (Lucide) and ~3,500 brand logos (Simple Icons) bundled, with search and filters — nothing is fetched online.
- **Standalone mode:** if the computer is off, the board shows a desk clock/weather and still runs webhook / Home Assistant / MQTT buttons by itself.
- **USB cable mode** (HTTP tunnelled over the serial port) as an alternative to Wi-Fi.
- **Screensaver while the computer is locked:** photos, clock and a "Locked" notice, or screen off, chosen per device; nothing runs while locked ([details](docs/en/PLATFORMS.md#while-the-computer-is-locked-turn-off-or-screensaver)).
- **In-app updates:** tells you when a new version is out and updates with one click, on macOS, Windows and Linux; nothing is installed without the click ([details](docs/en/INSTALL.md#updates)).
- **Local access for your account only:** other accounts on the same computer cannot open the page or the local API without the key ([what it covers and what it does not](SECURITY.md#local-accounts)).
- **Local API, command line and MCP:** query, switch page, press an already configured button and adjust the screen, from a script or assistant; it does not edit buttons or run command buttons ([details](docs/en/API.md)).
- **OBS Studio:** scenes, recording, streaming, audio and virtual camera through [our plugin](plugins-proprios/obs.deckplugin/README.en.md).
- **Computer events for plugins** (opt-in): lock, sleep, focused app and apps opened or closed ([for authors](docs/en/PLUGIN-PROTOCOL.md)).
- **Per-button and per-board settings:** title color and size, "Toggle" between sequences of steps, and turning off the ESP board screen after a while without touches.
- **Our own plugins**, installed from a GitHub address: board battery, OBS Studio, Remote Player (for Spotify), Smart Home (Tuya, not tested yet), JMGO projector, Claude Code Panel (session state, display only), Soundboard (your own sound files), GitHub (read-only) and Docker and ports; there is also room for community ones ([list](docs/en/PLUGINS.md)).
- **Plugin settings screens** in the app's dark theme, separating "this button" from "all buttons"; and short plugin notices and alerts that show on the devices and on the page ([for authors](docs/en/PLUGIN-PROTOCOL.md#22-where-toast-and-alert-show-up)).
- **Plugins** (own `*.deckplugin` format; Ulanzi Studio plugins can be imported for compatibility), backup/restore of the whole setup, UI in English and Brazilian Portuguese.

## MiraBox N4 Pro (experimental)
Besides the ESP32 boards, the same app drives the **MiraBox N4 Pro**, a commercial USB deck, without the official software. The ESP board and the N4 can run together, each with its own pages and profiles.
- **10 keys** with image, tap action and hold action.
- **Touch strip** with 4 zones (they show the knobs' state or act as buttons) and swipe to change page.
- **4 knobs** with LEDs: system or Spotify/Apple Music volume (macOS), brightness, timeline, per-direction actions, page switching, plugins.
- **Background** with an image, GIF or video (MP4 H.264 or WebM, up to 20 s) as a single picture behind keys and strip, cropped on the page itself ([details](docs/en/N4PRO.md#background-image-gif-or-video)).
- Turns off when the computer sleeps or the screen is locked; on lock it can show a [screensaver](docs/en/PLATFORMS.md#while-the-computer-is-locked-turn-off-or-screensaver) instead (photo frame with clock).

Tested on macOS only. It ships in the [Releases](https://github.com/loez/stream-deck-esp/releases) packages from v1.4.0 on ([how to use](docs/en/INSTALL.md#mirabox-n4-pro)). Full usage and references: [docs/en/N4PRO.md](docs/en/N4PRO.md).

## Ulanzi D200 / D200H (experimental)
The same app also drives the **Ulanzi D200H** (and, in principle, the D200) over the USB cable, without Ulanzi Studio. It can run together with the ESP board and the N4, each with its own pages and profiles.
- **13 keys and one wide window**, all with image, tap action and hold action.
- Pages, folders, widgets, per-app profiles and backup, like the other devices. Plugin buttons are supported; actions that only work on knobs are hidden, since the device has none.
- Brightness and sleep set on the configuration page; screen off when the computer sleeps or is locked (or a screensaver on lock, on ESP boards too).
- Animated GIFs, with limits: up to 4 keys at once, about 4 frames per second ([details](docs/en/D200.md)).

**Tested so far:** on **macOS**, keys, images, fixed bar, carousel and basic use on a single D200H (firmware 5.3.6), with the packaged app opening and connecting; on **Linux (Manjaro / KDE Plasma Wayland)**, tested by a contributor on a **D200**: the udev rule, packaged app (including minimized XDG autostart), 13 keys, wide window (458×196), fixed bar (full row and 3 keys only), carousel, resource monitor (CPU, GPU, RAM, disk and network), native plugins (including wide images preserving aspect ratio). Disk, network and the icon proportions shipped in v1.8.0. Also tested: Wayland shortcuts/focused-app switching (`ydotool` and `kdotool`), active icon themes and D-Bus screen lock. **Not yet tested on the device:** computer sleep/resume, long-running use, Windows, battery in the resource monitor (tested on a desktop PC) and Linux desktops other than KDE Plasma Wayland. It ships in the [Releases](https://github.com/loez/stream-deck-esp/releases) packages from v1.6.0 on. With our app closed, the device goes back to its own screen. How to use it and references: [docs/en/D200.md](docs/en/D200.md).

## How it works
```
 ESP32-S3 or P4 board (firmware, src/)  <--Wi-Fi (mDNS) or USB cable-->  desktop app (Electron + Node server, node/ and app/)
   draws the buttons (LVGL), reads touch                            config page at http://localhost:8765, runs the actions
```
The board finds the app by mDNS (`_streamdeck._tcp`), downloads button images, and reports touches. The server decides the layout from the screen size/density the board reports, so the same firmware logic works on different panels.

## Supported hardware
- **LCDWiki ES3C28P** (a.k.a. Fikra "Preta"): ESP32-S3, 2.8" 320×240 ILI9341 + FT6336G touch, 16 MB flash, 8 MB PSRAM — the reference board, tested. Default grid 4×2.
- **Guition JC1060P470C**: ESP32-P4 (JC-ESP32P4-M3 module), 7" 1024×600 MIPI-DSI (JD9165) + GT911 touch, 16 MB flash, 32 MB PSRAM, Wi-Fi via the on-board ESP32-C6 — the "big board": grids up to 8×6 (48 buttons). Image, touch, Wi-Fi, pairing, USB cable and the large screen: tested ([notes and pitfalls](docs/en/hardware/JC1060P470.md)). From v1.12.0 on the Release ships its firmware ([how to flash](docs/en/FIRMWARE.md)); you can also build it with `pio run -e jc1060p470 -t upload`. Careful either way: it writes the bootloader and partition table; back up the flash first and **do not flash it** if the board runs a launcher or another multi-app setup. Only one board is connected at a time; each screen size uses its own [profile](docs/en/PROFILES.md).
- **Other boards:** the firmware is portable (one `src/board_<name>.cpp` per board). Needs an ESP32-S3 or ESP32-P4 with PSRAM and a touch screen. See [docs/en/ADAPT-BOARD.md](docs/en/ADAPT-BOARD.md).
- **MiraBox N4 Pro** (experimental, optional): a commercial USB deck with 10 keys, a touch strip and 4 knobs, driven directly by the server without the official app. Tested on macOS only ([details and references](docs/en/N4PRO.md)). Not affiliated with MiraBox.
- **Ulanzi D200H / D200** (experimental, optional): a commercial USB deck with 13 keys and a wide window, driven directly by the server. D200H tested on macOS; D200 tested on Linux (Manjaro / KDE Plasma Wayland) by a contributor ([details and references](docs/en/D200.md)). Not affiliated with Ulanzi.

## Quick start
1. **App:** download the package for your system from the Releases page (macOS `.dmg`, Windows `.zip`, Linux `.tar.gz`; see [docs/en/INSTALL.md](docs/en/INSTALL.md) for the unsigned-app steps). Or run from source: `cd node && npm ci && npm start`, then open <http://localhost:8765>.
2. **Firmware:** flash the prebuilt binary for your board from the Release with `esptool` ([docs/en/FIRMWARE.md](docs/en/FIRMWARE.md)) or build it yourself: `pip install platformio`, then with the board plugged in `pio run -t upload` (ES3C28P) or `pio run -e jc1060p470 -t upload` (JC1060P470C). (Back up the factory firmware first: [ES3C28P](docs/en/hardware/ES3C28P.md), [JC1060P470C](docs/en/hardware/JC1060P470.md).)
3. **Wi-Fi:** on first boot the board opens its own Wi-Fi portal to pick your network. Until it connects to the app it shows the project logo and "Procurando o computador…" (searching for the computer).
4. **Pair:** in the app, click **Parear placa** (pair board) and the board gets its access token. Done — configure buttons in the page.

## Development
```bash
cd node && npm ci && npm test          # server tests (npm run test:ci = the portable subset used by CI)
cd app  && npm ci && npm run dev       # desktop app in development (npm run dist = package for your OS)
pio run                                 # compile the firmware (add -t upload to flash)
```
CI (GitHub Actions) runs the server tests on macOS/Windows/Linux, a real PulseAudio + MPRIS media test on Linux, a PowerShell media test on Windows, compiles the firmware and packages the app.

## Platform status
| | macOS | Linux | Windows |
|---|---|---|---|
| Server, tests, packaging | tested on hardware | tested in CI and Docker; app used by a contributor on a real desktop (Manjaro / KDE Plasma Wayland with D200) | tested in CI |
| Shortcuts, media, focused-app switching | tested | `xdotool`/`playerctl`/`pactl` (media in CI); Wayland tested on KDE Plasma with `ydotool` and `kdotool` | PowerShell; **effects not yet confirmed on a real machine** |
Details and a manual Windows test script: [docs/en/PLATFORMS.md](docs/en/PLATFORMS.md).

## Documentation
[Install](docs/en/INSTALL.md) · [Devices: sizes and pitfalls](docs/en/DEVICES.md) · [Flash the firmware](docs/en/FIRMWARE.md) · [Platforms](docs/en/PLATFORMS.md) · [Standalone mode](docs/en/STANDALONE-MODE.md) · [Profiles per board](docs/en/PROFILES.md) · [USB protocol](docs/en/USB-PROTOCOL.md) · [Sliders](docs/en/SLIDERS.md) · [Large screen](docs/en/LARGE-SCREEN.md) · [Carousel](docs/en/CAROUSEL.md) · [Run command](docs/en/COMMANDS.md) · [Local API, CLI and MCP](docs/en/API.md) · [Browser notifications](docs/en/NOTIFICATIONS.md) · [Plugin list](docs/en/PLUGINS.md) · [Create a plugin](docs/en/CREATE-PLUGIN.md) · [Board Battery plugin](docs/en/BATTERY-PLUGIN.md) · [Plugin protocol](docs/en/PLUGIN-PROTOCOL.md) · [Translations](docs/en/TRANSLATION.md) · [Adapt to another board](docs/en/ADAPT-BOARD.md) · [New-board test battery](docs/en/NEW-BOARD-TESTS.md) · Hardware notes: [ES3C28P](docs/en/hardware/ES3C28P.md), [JC1060P470C](docs/en/hardware/JC1060P470.md), [RAM](docs/en/hardware/MEMORY-RAM.md), [cores](docs/en/hardware/MULTICORE.md), [LVGL](docs/en/hardware/LVGL-PERFORMANCE.md). The code READMEs: [node/](node/README.en.md), [app/](app/README.en.md).
Every document is also available in Portuguese (the `docs/` root).

## Security model
The server listens on all interfaces so the board can reach it, but the configuration page and settings accept **localhost only, from your own user account**; the board authenticates with a token obtained in a 90-second pairing window. Do not expose port 8765 outside your LAN. **Plugins run code with your user's permissions** — install only plugins you trust. Standalone mode stores webhook/Home Assistant/MQTT secrets in the board's flash in clear text; never publish a flash dump. See [SECURITY.md](SECURITY.md).

## Privacy: update check
The desktop app asks GitHub whether there is a newer release (at startup and every 6 hours). No account, key or identifier is sent, nothing is installed without your click, and you can turn it off in the tray menu or in Settings ([details](docs/en/INSTALL.md#updates)).

## Credits
Who made it: [CONTRIBUTORS.md](CONTRIBUTORS.md). References for the USB decks: [MiraBox N4 Pro](docs/en/N4PRO.md#references) · [Ulanzi D200/D200H](docs/en/D200.md#references).

## License
MIT — see [LICENSE](LICENSE). Third-party components: [NOTICE.md](NOTICE.md).
