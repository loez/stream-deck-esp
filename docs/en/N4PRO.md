# MiraBox N4 Pro

*[Português](../N4PRO.md)*

> **Experimental.** Tested only on macOS, with a single N4 Pro. Windows and Linux have not been tested with the device.

Support for the N4 Pro (USB `5548:1021`; `1023` and `1008` are also recognized, untested): the server talks to the device over the cable, without the official app. This is an independent implementation, not related to MiraBox. The ESP and the N4 can run together, each with its own pages and profiles.

**Carousel:** a key or a strip zone can cycle through several widgets, monitors or plugins; the strip has no hold ([guide](CAROUSEL.md)).

## Before you start
- Use a Releases package from v1.4.0 on, or [build the app](INSTALL.md#mirabox-n4-pro).
- Quit the official app (Stream Dock) completely and disable its autostart: both cannot use the device at the same time.
- macOS: if the app cannot open the device, check System Settings > Privacy & Security > Input Monitoring.
- Linux: install the `tools/99-mirabox.rules` udev rule (instructions inside the file; it covers `5548:1021`, `1023` and `1008`).
- When running from the repository without the app and with `DECK_NOMDNS` or `DECK_DRYRUN` set, also set `DECK_HID=1`.

## Controls
| Control | What it does |
|---|---|
| 10 keys | same as the board buttons; holding (about half a second) runs the hold action |
| 4 knobs | turning, pressing and holding have their own actions, per page; each knob has an LED |
| Touch strip (4 segments) | an empty segment shows the state of the knob below and tapping it counts as pressing that knob; with an action it becomes a button (tap only, no hold) |
| Swipe on the strip | with no action: next page (swiping left) or previous page (swiping right) |

- **Turning** a knob can be: system or app volume, computer screen brightness, timeline (key steps), one action per direction (with optional extra ones while the knob is held down), change page, N4 brightness, or a plugin with a knob action.
- **First page** of a new N4: knob 1 = volume (press = mute), knob 2 = N4 brightness, knob 4 = change page (press = home). Other pages start with empty knobs; swiping on the strip still changes pages.
- Knob LED: the chosen color (cyan if automatic), red when what it controls is in alert (muted), off if the knob has no action.
- While the screens are off, the first tap, turn or press only wakes the device.
- Holding a knob (and turning while held) depends on the device reporting when the knob is released; without that report it counts as a press. Still to be checked on the device.

Knobs can also [run a command](COMMANDS.md) when turned (`%d` = steps turned).

## Configuration page
Pick **N4 Pro** at the top ([when the switcher shows up](INSTALL.md#device-switcher)). Drag an action onto a key, a segment, a knob or a swipe arrow; the list only shows what the selected control accepts ("Show all" removes the filter). Dropped on a knob, a turning action goes to the turn and the others to the press. You can drag an image onto a key, a segment or a knob.

Pages, subfolders, the fixed bar (bottom row, 5 keys), profiles, backup and app linking work as on the board, kept separate from it. There is no button merging, standalone mode or pairing. **Settings > Device and screen** holds: turn N4 support on or off, screen brightness (default 80%) and LED brightness (60%), turn the screen off after an idle time (10 minutes; can be "never"), title font and fixed bar.

## Background (image, GIF or video)
From v1.5.0 on.
In **Settings > Device and screen > Background**: pick **This page** or **All pages**, the area (**Keys and strip** or **Strip only**) and the file.

- Uses the N4's own background layer: a single 800×480 picture behind keys and strip, kept only in its RAM (gone when the app closes). Icons are sent with transparency on top.
- GIF and video animate the whole background (up to ~12 frames/s); only the background is re-sent, icons stay.
- Video is converted into frames by the page itself, without sound, up to 20 s (no ffmpeg needed). Before applying, the **Crop to fit** window lets you drag and zoom a frame with the screen's proportions (800×480, or 800×134 for the strip only) and, for video, pick the clip (up to 20 s). Cancelling applies nothing. Use MP4 (H.264) or WebM; ProRes and AVI are not supported. Animated WebP and APNG are converted when the browser can; HEIC must become JPEG or PNG (Safari converts it).
- **Limits:** GIF up to **10 MB**, 2048×2048 pixels, 600 frames and 100 million pixels across all frames (e.g. 480×480 with 430 frames); the chosen video file up to **100 MB** (only the converted clip, up to 20 s, is sent). A larger file is refused with the limit in the message. A heavier GIF saved before this version is not deleted: it keeps animating if it fits the dimensions, frames and pixels (up to 25 MB) and otherwise shows as a still image. The same GIF limits apply to buttons.
- A page can have its own background, use the one for all pages or have none. With a background (image, GIF or video) no key is tinted: the background shows as is; names, widgets and knobs have no plate and stay readable thanks to an outline and shadow. **Cards and bars over the background** brings back a neutral plate (25, 50 or 75%). Short notices keep their plate. The N4 has no per-button background (ESP boards and the D200 do: [button background](LARGE-SCREEN.md#button-background)). For uploaded images the file's transparency applies and the flat card of downloaded icons is removed; without a background the look is unchanged. Opaque photos and plugin icons with their own background stay opaque.
- The device bezel hides what falls between the keys.

On ESP boards the same block accepts an image, shown inside the buttons (a GIF shows its first frame). No firmware flashing is needed; gaps and the status bar stay dark.

## Responsiveness and messages
When the computer goes to sleep or the screen is locked, the desktop app turns the N4 off and reconnects once it is awake and unlocked (not when running the server directly). On sleep the N4 always turns off: it cannot hold a picture without the computer, so there is no sleep screensaver (see [sleep](PLATFORMS.md#when-the-computer-sleeps)). On lock you can replace turning off with a [screensaver](PLATFORMS.md#while-the-computer-is-locked-turn-off-or-screensaver). On Linux, screen locking relies on `dbus-monitor` and the session `ScreenSaver` D-Bus interface.

A key with no hold action fires as soon as it is pressed; with one, it fires on release. The screens only show a message when an action fails; turning a volume or brightness knob shows the level.

## Plugins
A knob only takes plugin actions declared for knobs (`"controllers": ["Encoder"]`); keys, segments and swipes take key actions. A Ulanzi plugin adapted before knob support needs its SDK updated (`node sdk/adaptar-plugin.mjs "<folder>" --atualizar`, see [PLUGIN-PROTOCOL.md](PLUGIN-PROTOCOL.md)).

## Testing without the device
```bash
cd node
DECK_DATA=$(mktemp -d) DECK_PORT=8899 DECK_NOMDNS=1 DECK_DRYRUN=1 DECK_NOPLUGINS=1 DECK_N4=mock node src/main.ts
```

## Checking on the device
With the official app closed:
1. Image position and orientation on every key and segment.
2. Short and long press on the keys; tap the segments; swipe both ways.
3. Each knob: turn both ways, press, hold, LED color.
4. Ten idle minutes (the screen keeps responding), then sleep and wake.
5. Unplug and replug the cable; suspend and resume the computer.

If the screen freezes, unplug and replug the cable. Do not update the firmware because of this.

## References
The code is our own, written in TypeScript; nothing was copied from the projects below. They were consulted to understand the USB protocol, together with tests on the device and observation of the official app. Thanks to their authors.

| Project | License | Consulted for |
|---|---|---|
| [MiraboxSpace/StreamDock-Device-SDK](https://github.com/MiraboxSpace/StreamDock-Device-SDK) | MIT | vendor SDK: commands, keys, knobs and touch strip |
| [MiraboxSpace/companion-surface-mirabox-stream-dock](https://github.com/MiraboxSpace/companion-surface-mirabox-stream-dock) | MIT | Companion surface |
| [bitfocus/companion-surface-mirabox-stream-dock](https://github.com/bitfocus/companion-surface-mirabox-stream-dock) | MIT | TypeScript with node-hid |
| [lukasMega/DeckBridge](https://github.com/lukasMega/DeckBridge) | MIT | measurements on the AKP05E model |
| [breakstring/agent-deck](https://github.com/breakstring/agent-deck) | MIT | test reports on an N4 Pro |
| [hip808/mirabox-ableton](https://github.com/hip808/mirabox-ableton) | MIT | input events |
| [agentkyo/freedock](https://github.com/agentkyo/freedock) | MIT | protocol |
| [acarist/n4bar](https://github.com/acarist/n4bar) | MIT | N4 usage on macOS |
| [sejtam-dev/AKP05E-Open-Firmware](https://github.com/sejtam-dev/AKP05E-Open-Firmware) | Apache-2.0 | device behaviour |
| [4ndv/mirajazz](https://github.com/4ndv/mirajazz) | MPL-2.0 | transport layer |
| [ambiso/mirajazz](https://github.com/ambiso/mirajazz) | MPL-2.0 | transport layer |
| [truelecter/n4ctl](https://github.com/truelecter/n4ctl) | MPL-2.0 | protocol |
| [ambiso/opendeck-akp05](https://github.com/ambiso/opendeck-akp05) | GPL-3.0 | N4 model identifiers and events |
| [zeccola/ajazz-akp05](https://github.com/zeccola/ajazz-akp05) | GPL-3.0 | AKP05 protocol |
| [penguinwokrs/OpenDeck](https://github.com/penguinwokrs/OpenDeck) | GPL-3.0 | protocol |
