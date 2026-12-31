# Devices: sizes, what fits and pitfalls

*[Português](../APARELHOS.md)*

**Read this before creating a feature, a widget or a plugin.** The numbers below come from the code (`node/src/settings.ts`, `layout.ts`, `background.ts`, `anim.ts`, `gif-decode.ts`, the drivers and the firmware). Anything that depends on a device and **was not measured or checked** is marked **(not measured)**.

## Overview

| | ES3C28P (ESP32-S3) | JC1060P470C (ESP32-P4) | MiraBox N4 Pro | Ulanzi D200 / D200H |
|---|---|---|---|---|
| Screen | 320x240 (2.8") | 1024x600 (7") | 10 keys + touch strip | 13 keys + wide window |
| ppi used in calculations | 143 | 170 | 160 **(not measured)** | 220 **(not measured)** |
| Who draws | the server sends each button image; the board draws the name strip and some widgets | same as S3 | the server draws everything into the image | the server draws everything into the image |
| Input | touch screen | touch screen | keys, touch strip, 4 knobs | physical keys |

## Resolution of each area
The tables come from the server code (`node test/devices-doc.ts --write`); a test fails if they go stale. A button without a title uses the whole area.

<!-- medidas:inicio (gerado por node/test/devices-doc.ts) -->

### ES3C28P (ESP32-S3), 320x240

Grids: 2 to 4 columns x 2 to 4 rows; title font from 10 to 16 px. "Strip · free" = title strip height and the area left for the drawing.

| Grid | Button | W/H | Strip · free (font 12) | Font 10 | Font 16 | Height without status bar |
| --- | --- | --- | --- | --- | --- | --- |
| 2x2 | 152x96 | 1.58 | 32 · 152x64 | 26 · 152x70 | 42 · 152x54 | 112 |
| 2x3 | 152x62 | 2.45 | 16 · 152x46 | 26 · 152x36 | 21 · 152x41 | 72 |
| 2x4 | 152x45 | 3.38 | 16 · 152x29 | 13 · 152x32 | 21 · 152x24 | 53 |
| 3x2 | 99x96 | 1.03 | 32 · 99x64 | 26 · 99x70 | 42 · 99x54 | 112 |
| 3x3 | 99x62 | 1.60 | 16 · 99x46 | 26 · 99x36 | 21 · 99x41 | 72 |
| 3x4 | 99x45 | 2.20 | 16 · 99x29 | 13 · 99x32 | 21 · 99x24 | 53 |
| 4x2 | 73x96 | 0.76 | 32 · 73x64 | 26 · 73x70 | 42 · 73x54 | 112 |
| 4x3 | 73x62 | 1.18 | 16 · 73x46 | 26 · 73x36 | 21 · 73x41 | 72 |
| 4x4 | 73x45 | 1.62 | 16 · 73x29 | 13 · 73x32 | 21 · 73x24 | 53 |

**Merged buttons.** Width depends only on the grid columns and how many are merged; height only on the rows. A `c` x `r` button has the width for `c` and the height for `r`.

| Width: grid columns | 1 | 2 | 3 | 4 |
| --- | --- | --- | --- | --- |
| 2 | 152 | 310 |  |  |
| 3 | 99 | 204 | 309 |  |
| 4 | 73 | 152 | 231 | 310 |

| Height: grid rows | 1 | 2 | 3 | 4 |
| --- | --- | --- | --- | --- |
| 2 | 96 | 198 |  |  |
| 3 | 62 | 130 | 198 |  |
| 4 | 45 | 96 | 147 | 198 |

### JC1060P470C (ESP32-P4), 1024x600

Grids: 2 to 8 columns x 2 to 6 rows; title font from 10 to 19 px. "Strip · free" = title strip height and the area left for the drawing.

| Grid | Button | W/H | Strip · free (font 12) | Font 10 | Font 19 | Height without status bar |
| --- | --- | --- | --- | --- | --- | --- |
| 2x2 | 504x276 | 1.83 | 32 · 504x244 | 26 · 504x250 | 48 · 504x228 | 292 |
| 2x3 | 504x182 | 2.77 | 32 · 504x150 | 26 · 504x156 | 48 · 504x134 | 192 |
| 2x4 | 504x135 | 3.73 | 32 · 504x103 | 26 · 504x109 | 48 · 504x87 | 143 |
| 2x5 | 504x107 | 4.71 | 32 · 504x75 | 26 · 504x81 | 48 · 504x59 | 113 |
| 2x6 | 504x88 | 5.73 | 32 · 504x56 | 26 · 504x62 | 48 · 504x40 | 93 |
| 3x2 | 334x276 | 1.21 | 32 · 334x244 | 26 · 334x250 | 48 · 334x228 | 292 |
| 3x3 | 334x182 | 1.84 | 32 · 334x150 | 26 · 334x156 | 48 · 334x134 | 192 |
| 3x4 | 334x135 | 2.47 | 32 · 334x103 | 26 · 334x109 | 48 · 334x87 | 143 |
| 3x5 | 334x107 | 3.12 | 32 · 334x75 | 26 · 334x81 | 48 · 334x59 | 113 |
| 3x6 | 334x88 | 3.80 | 32 · 334x56 | 26 · 334x62 | 48 · 334x40 | 93 |
| 4x2 | 249x276 | 0.90 | 32 · 249x244 | 26 · 249x250 | 48 · 249x228 | 292 |
| 4x3 | 249x182 | 1.37 | 32 · 249x150 | 26 · 249x156 | 48 · 249x134 | 192 |
| 4x4 | 249x135 | 1.84 | 32 · 249x103 | 26 · 249x109 | 48 · 249x87 | 143 |
| 4x5 | 249x107 | 2.33 | 32 · 249x75 | 26 · 249x81 | 48 · 249x59 | 113 |
| 4x6 | 249x88 | 2.83 | 32 · 249x56 | 26 · 249x62 | 48 · 249x40 | 93 |
| 5x2 | 198x276 | 0.72 | 32 · 198x244 | 26 · 198x250 | 48 · 198x228 | 292 |
| 5x3 | 198x182 | 1.09 | 32 · 198x150 | 26 · 198x156 | 48 · 198x134 | 192 |
| 5x4 | 198x135 | 1.47 | 32 · 198x103 | 26 · 198x109 | 48 · 198x87 | 143 |
| 5x5 | 198x107 | 1.85 | 32 · 198x75 | 26 · 198x81 | 48 · 198x59 | 113 |
| 5x6 | 198x88 | 2.25 | 32 · 198x56 | 26 · 198x62 | 48 · 198x40 | 93 |
| 6x2 | 164x276 | 0.59 | 32 · 164x244 | 26 · 164x250 | 48 · 164x228 | 292 |
| 6x3 | 164x182 | 0.90 | 32 · 164x150 | 26 · 164x156 | 48 · 164x134 | 192 |
| 6x4 | 164x135 | 1.21 | 32 · 164x103 | 26 · 164x109 | 48 · 164x87 | 143 |
| 6x5 | 164x107 | 1.53 | 32 · 164x75 | 26 · 164x81 | 48 · 164x59 | 113 |
| 6x6 | 164x88 | 1.86 | 32 · 164x56 | 26 · 164x62 | 48 · 164x40 | 93 |
| 7x2 | 139x276 | 0.50 | 32 · 139x244 | 26 · 139x250 | 48 · 139x228 | 292 |
| 7x3 | 139x182 | 0.76 | 32 · 139x150 | 26 · 139x156 | 48 · 139x134 | 192 |
| 7x4 | 139x135 | 1.03 | 32 · 139x103 | 26 · 139x109 | 48 · 139x87 | 143 |
| 7x5 | 139x107 | 1.30 | 32 · 139x75 | 26 · 139x81 | 48 · 139x59 | 113 |
| 7x6 | 139x88 | 1.58 | 32 · 139x56 | 26 · 139x62 | 48 · 139x40 | 93 |
| 8x2 | 121x276 | 0.44 | 32 · 121x244 | 26 · 121x250 | 48 · 121x228 | 292 |
| 8x3 | 121x182 | 0.66 | 32 · 121x150 | 26 · 121x156 | 48 · 121x134 | 192 |
| 8x4 | 121x135 | 0.90 | 32 · 121x103 | 26 · 121x109 | 48 · 121x87 | 143 |
| 8x5 | 121x107 | 1.13 | 32 · 121x75 | 26 · 121x81 | 48 · 121x59 | 113 |
| 8x6 | 121x88 | 1.38 | 32 · 121x56 | 26 · 121x62 | 48 · 121x40 | 93 |

**Merged buttons.** Width depends only on the grid columns and how many are merged; height only on the rows. A `c` x `r` button has the width for `c` and the height for `r`.

| Width: grid columns | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2 | 504 | 1014 |  |  |  |  |  |  |
| 3 | 334 | 674 | 1014 |  |  |  |  |  |
| 4 | 249 | 504 | 759 | 1014 |  |  |  |  |
| 5 | 198 | 402 | 606 | 810 | 1014 |  |  |  |
| 6 | 164 | 334 | 504 | 674 | 844 | 1014 |  |  |
| 7 | 139 | 284 | 429 | 574 | 719 | 864 | 1009 |  |
| 8 | 121 | 248 | 375 | 502 | 629 | 756 | 883 | 1010 |

| Height: grid rows | 1 | 2 | 3 | 4 | 5 | 6 |
| --- | --- | --- | --- | --- | --- | --- |
| 2 | 276 | 558 |  |  |  |  |
| 3 | 182 | 370 | 558 |  |  |  |
| 4 | 135 | 276 | 417 | 558 |  |  |
| 5 | 107 | 220 | 333 | 446 | 559 |  |
| 6 | 88 | 182 | 276 | 370 | 464 | 558 |

### MiraBox N4 Pro

| Area | Count | Resolution | W/H |
| --- | --- | --- | --- |
| Key | 10 (5x2) | 112x112 | 1.00 |
| Touch strip section (button) | 4 | 176x112 | 1.57 |
| Whole strip ("Strip only" background) | 1 | 800x134 | 5.97 |
| Whole screen ("Keys and strip" background) | 1 | 800x480 | 1.67 |
| Knob | 4 | no screen |  |

On the background, keys are at x = 16 + 164·column, y = 17 + 165·row; the visible strip starts at y = 346, with sections at x = 10 + 200·i, y = 361. A knob's state is drawn in the section above it (when that section is empty).

### Ulanzi D200 / D200H

| Area | Count | Resolution | W/H |
| --- | --- | --- | --- |
| Key | 13 | 196x196 | 1.00 |
| Double button (wide window) | 1 | 458x196 | 2.34 |

### Title on the N4 and D200

| Device | Font | Strip | Free on key | Free on section / wide window | Lines |
| --- | --- | --- | --- | --- | --- |
| N4 | 10 | 26 | 112x86 | 176x86 | 2 |
| N4 | 14 | 36 | 112x76 | 176x76 | 2 |
| N4 | 24 | 62 | 112x50 | 176x50 | 2 |
| D200 | 16 | 42 | 196x154 | 458x154 | 2 |
| D200 | 24 | 62 | 196x134 | 458x134 | 2 |
| D200 | 36 | 90 | 196x106 | 458x106 | 2 |

### How much text fits on a line (preferred font)

| Area | Font | Usable width | "a" / "M" characters | Lines |
| --- | --- | --- | --- | --- |
| S3 4x2 | 12 | 66 px | 9 / 6 | 2 |
| S3 4x4 | 12 | 66 px | 9 / 6 | 1 |
| P4 4x2 | 12 | 242 px | 34 / 22 | 2 |
| P4 8x6 | 12 | 114 px | 16 / 10 | 2 |
| N4 key | 14 | 105 px | 13 / 8 | 2 |
| N4 section | 14 | 169 px | 21 / 13 | 2 |
| D200 key | 24 | 189 px | 13 / 8 | 2 |
| D200 double button | 24 | 451 px | 32 / 19 | 2 |

Gap between buttons on the ESP: 6 px. Status bar: 36 px on top.

<!-- medidas:fim -->

- ESP: the grid is chosen on the configuration page (S3: 2 to 4 columns and rows; P4: 2 to 8 columns, 2 to 6 rows). There is a 36 px status bar on top (5 px without it), a 5 px margin and a 6 px gap between buttons. A button merged over `c` columns: `c*width + (c-1)*6` (same for height).
- N4 and D200 have a fixed grid and cannot merge buttons.
- **Fixed bar:** on the ESP it is a row or column of the grid itself (same sizes); on the N4 the bottom row (5 keys); on the D200 the bottom row (whole or just the 3 keys), the top row or the left column.
- **D200:** one panel behind windows; the visible area of each window on the D200H is **(not measured)**. The 458x196 wide window comes from community projects (some use 392x196) **(not measured by us beyond showing up on a D200H)**.
- The N4 bezel hides what falls between the windows (positions measured on a photo of the device).

## Text: font and how much fits
The font is Montserrat (the same on the server and the board). The title uses the preferred size and shrinks down to 10 px to fit; if it still does not, it is cut with `...`. How much fits in each area is in the tables above. On the ESP a smaller font may give a **taller** strip, because 2 lines then fit.

- The smallest text the code accepts is **10 px**: about 1.8 mm on the S3, 1.5 mm on the P4, 1.6 mm on the N4 and 1.2 mm on the D200, using the ppi above. **Legibility on the device was not measured**; on the D200 prefer 16 px or more.
- A larger font or a denser grid reduces the lines (2 only when at least 36 px remain for the icon).

Each button can have its own title **color** and **size** (Small, Normal, Large, Extra large: font and bar scale from the grid font, the bar is capped at 60% of the height and lines that do not fit are dropped). Works on the ESP boards, N4, D200 and in the preview. On ESP boards a title with a custom color or size is drawn into the image (no firmware flashing). It does not apply to text the board itself draws in standalone mode (battery, brightness) nor to N4 knob names; multi-line command output takes the color, not the size.

## Rules for whoever draws (feature, widget, plugin)
1. **Never assume a square or a fixed size.** Single-button ratios go from 0.44 (P4 8x2) to 5.73 (P4 2x6), and merged buttons go further. Test at least 73x45, 73x96, 112x112, 176x112, 121x88, 121x276, 196x196, 458x196 and 504x88.
2. **Measure the text** (`measureText` on the canvas, `textWidth` in `fit.ts`) and shrink it or change the layout. Do not size by height alone: "99.9 MB/s" in a height-proportional font does not fit in half an N4 strip section. In the network monitor the side-by-side layout is only used when width >= 2x height; below that, download on top and upload below.
3. **Account for the title strip.** With the title **on top**, the server draws widgets in the remaining area. With the title **at the bottom** (default), the strip covers the bottom of the drawing: leave a margin there.
4. **Plugin icon:** keeps its proportions, centered in the free area; without a title it uses the whole button. Applies to still images and to GIFs on the ESP and the N4.
5. **Symbols:** the board font does not have every character. Plugin text goes through `sanitizeGlyphs` (arrows become `<`, `>`, `^`, `v`); for arrows in an image, draw vectors.

## Touch, keys and gestures

| | Tap | Hold | Swipe |
|---|---|---|---|
| ESP (S3 and P4) | short tap, fires on release | about 400 ms (LVGL default, **not measured**) | horizontal, from 50 px (LVGL default): page change |
| N4 key | without a "hold" action fires on press; with one, on release | 600 ms | not applicable |
| N4 touch strip | tap | **does not exist** | left/right: page change (or action) |
| D200 | physical key | 600 ms | does not exist |

- ESP: in standalone mode, hold counts as tap and swipe does nothing. Dragging a slider does not change the page. If the touch queue fills up (network stalled), the button flashes red.
- ESP: a touch simulated over serial (`T x,y`) cannot be used to test holding; check with a finger.
- N4: turning and holding a knob depend on the device reporting its release **(not confirmed on the device)**.
- D200: no knobs, swipe, sliders or merged buttons.

## Images, GIF and animation

| | ESP | N4 | D200 |
|---|---|---|---|
| Format sent | RGB565 (deflate) | JPEG up to 9000 bytes; PNG with transparency up to 28000 | PNG (or JPEG if large), in a ZIP |
| GIF on a button | animates | animates | animates, with limits (up to 4 keys) |
| Animation limits | 8 buttons per page, 32 frames, 480 KB per button, 3 MB per page, minimum delay 70 ms (raised according to area: S3 1.0 Mpx/s, P4 6.0 Mpx/s) | 64 frames, minimum delay 100 ms, up to 3 frames per 90 ms tick (~30 frames/s across all screens) | 4 keys, 20 frames, minimum delay 250 ms, ~14 KB per frame; pauses on press, lock and sleep |
| Page background | still image inside the buttons (GIF/video: first frame) | image, GIF or video (up to 20 s, ~12 frames/s) | none |

- **Uploaded GIF:** up to 10 MB, 2048x2048, 600 frames and 100 million pixels over all frames. Background video: file up to 100 MB.
- **Still image and animation follow different code paths** (`render.ts` and `anim.ts` on the ESP; `n4/runtime.ts` on the N4). When you change the framing in one, change the other and test both.
- **N4:** the image is sent rotated 180° (the server handles it); JPEG quality drops until it fits the limit, so avoid noise and fine gradients.
- **D200H:** it left a key or the wide window **empty when it received an image with a repeated name**; the server uses a new name on every send (seen on the device). Do not reuse names.
- **D200:** the image must have the exact size (a smaller one becomes a solid color square, community report, **not measured**).

## What was and was not checked on a device (as of 1.12.0)
- **ES3C28P:** display, touch and Wi-Fi checked in earlier versions; the fixes from 1.7.1 on compile but **were not tested** on it.
- **JC1060P470C:** tested; battery pin not identified (the board battery monitor does not work).
- **N4 Pro:** tested on macOS only.
- **D200H / D200:** D200H tested on macOS; D200 tested by a contributor on Linux (Manjaro / KDE Plasma Wayland): udev rule, 13 keys, wide window (458×196), fixed bar (bottom — full row and 3 keys only), carousel, native plugins, D-Bus screen lock and Wayland actions (`ydotool`, `kdotool`). Sleep/resume, long-running use, Windows and other Linux desktops **not tested** on the device.
- **1.7.2 fixes:** they pass the automated tests; on a device, the author confirmed typing text with accents (macOS). The others were not checked one by one.
- **New in 1.8.0**, checked by the author on 30 December 2026, on macOS, on the JC1060P470C, the N4 Pro and the D200H: disk, network and the combined view in the resource monitor, a carousel with those readings, and plugin icons on wide buttons without stretching (D200H wide window, N4 Pro strip and merged buttons on the 7" board).
- **New in 1.9.0** (the switcher lists only devices that are connected or have something built on them): checked by the author on macOS, with all three configured, including unplugging and replugging the D200H. The single-device and no-device cases pass the automated tests but **were not checked on a device**.
- **New in 1.10.0**, checked by the author on 30 December 2026, on macOS, on the JC1060P470C, the N4 Pro and the D200H: open file or folder, stopwatch, countdown, "Toggle" with a look per step, copying buttons and sound mute. **Microphone** mute was checked only in the case where macOS cannot mute (G435 headset). The other two cases, the Windows/Super key and all of this on Windows and Linux pass automated tests only.
- **Screensaver on lock** (1.11.0), checked by the author on 30 December 2026, on macOS, with the real system lock, on the JC1060P470C, the N4 Pro and the D200H. On the JC1060P470C it needs the firmware fix below. Sleep, "turn off after", many hours of use, the ES3C28P, Windows and Linux **were not checked** on a device.
- **Firmware fix** (1.11.0): ESP boards could give up on a large image over the USB cable (on the JC1060P470C the screensaver stayed on a grey screen for about 20 s or more). With the fixed firmware a full-screen photo arrived in under 1 s. Checked on the JC1060P470C; on the ES3C28P it only compiles.
- **1.11.1 fixes** (by a contributor, tested by them on a D200 on Linux): the device clock no longer covers the wide window when it is touched, and media commands on Linux go to the player that is playing. On the D200H and other systems, automated tests only.
- **1.12.0**, checked by the author on 31 December 2026, on macOS: the version's test script on the JC1060P470C, the N4 Pro and the D200H, with a real OBS (includes animated GIFs on the D200H); in-app update on the Mac and on Windows, against a test release server, and on the Mac also from the real Release; access protection on Windows with a second account, before the last fixes. **Not checked:** plugin events with real lock and sleep (and on Windows), Linux desktop, ES3C28P, updating from a real Release on Windows and Linux, and the fixes made after the audit (on Windows and on a board, including OBS scene collection switching).
- **After 1.12.0** (version 1.13.0), checked by the author on 31 December 2026, on macOS and **only on the MiraBox N4 Pro**: the Soundboard, GitHub, Docker and ports and Claude Code Panel plugins (with the hooks really installed) and the Weather city search, which could fail with "fetch failed". **Not checked:** these on the D200H, the ESP32 boards, Windows and Linux (automated tests only, in CI and Docker); Smart Home with real devices; and the new settings screens, not yet seen by the author on a device or in the app.
- **Plugins:** the JMGO projector plugin (on a real projector) and the Remote Player (with a real Spotify Premium account) were checked by the author on 30 December 2026, on macOS. Smart Home **was not tested** with a real account or devices: it passes automated tests only.
- **Still unchecked:** battery level and charging in the monitor (the computer used has no battery, so it only shows `--`), animated plugin icons, the ES3C28P, Windows and Linux (on Linux, only the contributor test above, before the final adjustments).

More: [N4PRO.md](N4PRO.md) · [D200.md](D200.md) · [hardware/ES3C28P.md](hardware/ES3C28P.md) · [hardware/JC1060P470.md](hardware/JC1060P470.md) · [CREATE-PLUGIN.md](CREATE-PLUGIN.md) · [ADAPT-BOARD.md](ADAPT-BOARD.md)
