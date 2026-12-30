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

## Areas in pixels
"Strip" is the height reserved for the title (default, with the preferred font); "free" is what is left for the drawing when there is a title. A button without a title uses the whole area.

| Device and area | Size | Ratio (W/H) | Strip | Free |
|---|---|---|---|---|
| S3, 4x2 grid (default) | 73x96 | 0.76 | 32 | 73x64 |
| S3, 4x4 grid (densest) | 73x45 | 1.62 | 16 | 73x29 |
| S3, 2x2 grid, or 2 buttons merged in 4x2 | 152x96 | 1.58 | 32 | 152x64 |
| S3, 2x2 buttons merged in 4x2 | 152x198 | 0.77 | 32 | 152x166 |
| P4, 4x2 grid (default) | 249x276 | 0.90 | 32 | 249x244 |
| P4, 8x6 grid (densest) | 121x88 | 1.38 | 32 | 121x56 |
| P4, 2x2 buttons merged in 4x2 | 504x558 | 0.90 | 32 | 504x526 |
| N4, key | 112x112 | 1.00 | 36 | 112x76 |
| N4, touch strip section | 176x112 | 1.57 | 36 | 176x76 |
| D200, key | 196x196 | 1.00 | 62 | 196x134 |
| D200, wide window | 458x196 | 2.34 | 62 | 458x134 |

- ESP: the grid is chosen on the configuration page (S3: 2 to 4 columns and rows; P4: 2 to 8 columns, 2 to 6 rows). There is a 36 px status bar on top (5 px without it), a 5 px margin and a 6 px gap between buttons. A button merged over `c` columns: `c*width + (c-1)*6` (same for height).
- N4 and D200 have a fixed grid and cannot merge buttons.
- **Fixed bar:** on the ESP it is a row or column of the grid itself (same sizes); on the N4 the bottom row (5 keys); on the D200 the bottom row (whole or just the 3 keys), the top row or the left column.
- **N4 background:** 800x480 screen. Keys at x = 16 + 164·column, y = 17 + 165·row; the visible strip starts at y = 346, with sections at x = 10 + 200·i, y = 361. The bezel hides what falls between the windows (positions measured on a photo of the device).
- **D200:** one panel behind windows; the visible area of each window on the D200H is **(not measured)**. The 458x196 wide window comes from community projects (some use 392x196) **(not measured by us beyond showing up on a D200H)**.

## Text: font and how much fits
The font is Montserrat (the same on the server and the board). The title uses the preferred size and shrinks down to 10 px to fit; if it still does not, it is cut with `...`.

| Area | Preferred size (selectable range) | Usable width | Characters per line at preferred size ("a" / "M") | Lines |
|---|---|---|---|---|
| S3 4x2 (73 px) | 12 (10 to 16) | 66 px | ~9 / 6 | 2 |
| S3 4x4 | 12 | 66 px | ~9 / 6 | 1 |
| P4 8x6 (121 px) | 12 (10 to 19) | 114 px | ~16 / 10 | 2 |
| N4 key | 14 (10 to 24) | 105 px | ~13 / 8 | 2 |
| N4 strip | 14 | 169 px | ~21 / 13 | 2 |
| D200 key | 24 (16 to 36) | 189 px | ~13 / 8 | 2 |
| D200 wide window | 24 | 451 px | ~32 / 19 | 2 |

- The smallest text the code accepts is **10 px**: about 1.8 mm on the S3, 1.5 mm on the P4, 1.6 mm on the N4 and 1.2 mm on the D200, using the ppi above. **Legibility on the device was not measured**; on the D200 prefer 16 px or more.
- A larger font or a denser grid reduces the lines (2 only when at least 36 px remain for the icon).

## Rules for whoever draws (feature, widget, plugin)
1. **Never assume a square or a fixed size.** Ratios go from 0.76 to 2.34. Test at least 73x45, 73x96, 112x112, 176x112, 121x88, 196x196 and 458x196.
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
| GIF on a button | animates | animates | **shown still** |
| Animation limits | 8 buttons per page, 32 frames, 480 KB per button, 3 MB per page, minimum delay 70 ms (raised according to area: S3 1.0 Mpx/s, P4 6.0 Mpx/s) | 64 frames, minimum delay 100 ms, up to 3 frames per 90 ms tick (~30 frames/s across all screens) | not applicable |
| Page background | still image inside the buttons (GIF/video: first frame) | image, GIF or video (up to 20 s, ~12 frames/s) | none |

- **Uploaded GIF:** up to 10 MB, 2048x2048, 600 frames and 100 million pixels over all frames. Background video: file up to 100 MB.
- **Still image and animation follow different code paths** (`render.ts` and `anim.ts` on the ESP; `n4/runtime.ts` on the N4). When you change the framing in one, change the other and test both.
- **N4:** the image is sent rotated 180° (the server handles it); JPEG quality drops until it fits the limit, so avoid noise and fine gradients.
- **D200H:** it left a key or the wide window **empty when it received an image with a repeated name**; the server uses a new name on every send (seen on the device). Do not reuse names.
- **D200:** the image must have the exact size (a smaller one becomes a solid color square, community report, **not measured**).

## What was and was not checked on a device (as of 1.7.2)
- **ES3C28P:** display, touch and Wi-Fi checked in earlier versions; the fixes from 1.7.1 on compile but **were not tested** on it.
- **JC1060P470C:** tested; battery pin not identified (the board battery monitor does not work).
- **N4 Pro:** tested on macOS only.
- **D200H:** tested on macOS; the D200 was checked with 1.6.0. Plugins, sleep, Windows and Linux **not tested** on the device.
- Disk, network and battery in the resource monitor and the plugin icon proportions (after 1.7.2): checked by automated tests only, **on no device**.

More: [N4PRO.md](N4PRO.md) · [D200.md](D200.md) · [hardware/ES3C28P.md](hardware/ES3C28P.md) · [hardware/JC1060P470.md](hardware/JC1060P470.md) · [CREATE-PLUGIN.md](CREATE-PLUGIN.md) · [ADAPT-BOARD.md](ADAPT-BOARD.md)
