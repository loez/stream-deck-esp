# Large screen: fixed bar, blocks, templates, per-app profiles and mixer

*[Português](../TELA-GRANDE.md)*

On a screen like the Guition JC1060P470C (7", grid up to 8x6 = 48 buttons) there is room for a lot more. Everything below is server-side configuration: **no new firmware**, the board just receives buttons (merged and sliders, as always).

**Carousel:** one button can cycle through several widgets, monitors or plugins ([guide](CAROUSEL.md)).

## Fixed bar
A row (bottom or top) or column (left or right) of the grid that shows on **every page**: navigation, volume, mute, "Home"...
- Turn it on in **Settings → grid → Fixed bar**. Click one of its buttons to edit (the bar is a hidden page, edited like any other; buttons can be merged **along** it).
- Page buttons that sat in that area stay saved and **come back** if the bar is turned off.
- The bar's images are not downloaded again on every page change.
- It does not apply in standalone mode (the board shows only the page chosen there).

## Ready-made blocks
Select an **empty** button and pick a "Ready-made block" (bar under the grid): clock 2x2, weather 2x2, Now playing 3x3, resource monitor, notifications, volume/brightness (tall or wide slider) and the **audio mixer**. The server uses the largest size that fits from that corner and never covers the fixed bar.

The **resource monitor** shows, for the computer: CPU, GPU, RAM, disk, network (download and upload), battery or the CPU/GPU/RAM summary (disk, network and battery from v1.8.0 on). Pick it under **Show** in the button panel. With no battery (desktop PC) or no GPU reading it shows `--`.

## Page templates ("+")
- **Dashboard**: Now playing, clock, weather, volume, resources, notifications and brightness, packed into the current grid.
- **Audio mixer**: one slider per app (see below) plus Now playing and clock.

## Per-app profiles
In "+": VS Code, Figma, Photoshop, Premiere Pro and Chrome. The page is created with the app's shortcuts (`Cmd` becomes `Ctrl` outside the Mac) and **linked to the app**: when it comes to the front, the board switches page by itself (automatic switching). If the app is not installed, the page is created unlinked and you link it later in the page menu.
If more than one app matches (for example Google Chrome, Brave and Edge), the link uses the first one in the profile's list (Google Chrome comes first); utilities such as "Chrome Remote Desktop" are ignored.
Hotkeys and typed text are **not sent when the app in front is Stream Deck ESP itself** (the settings window): the press shows "switch to the target app". Test hotkeys with the target app in front (or from the board).
**"From the app in focus…"**: click, switch to the app and wait; the page is created and linked to it (with a matching profile, if any).

## Audio mixer (per-app volume)
A "Volume of an app" slider takes the app name:

| System | What works |
|---|---|
| macOS | Spotify (`spotify`) and Apple Music (`music`): macOS does not let other apps' volume be controlled from outside |
| Linux | any app that is playing (`discord`, `firefox`...), through `pactl` (PulseAudio/PipeWire); Spotify also through `playerctl` |
| Windows | any app with sound (Core Audio sessions, by process name). **Implemented, not yet validated on real hardware** |

An app only shows up while it is playing. The field suggests the apps making sound right now.

## Site icon
On an **Open a website** button, **Site icon** downloads the icon straight from the site you typed (`apple-touch-icon`, `icon` or `/favicon.ico`, SVG/PNG before ICO) and centers it on the button (light background if the logo is dark). Nothing goes through a third-party service: the only request goes to the site itself. `npm run test:favicon`.

## Button background
ESP boards and D200/D200H. In the button panel, **Background image…** picks a still image (JPEG, PNG etc., up to 25 MB; no GIF or video) and crops it to the button's shape (merged buttons and the D200 wide window included). Each button has its own; it wins over the page background. **Remove background**, the trash can or the Delete key remove it (the file is deleted once no button or profile uses it). It is part of the backup.

Over any background (button or page) there is no card or bar: the whole picture shows, and text and drawings get a shadow. **Cards and bars over the background** (Settings > Device and screen) brings back a 25 to 75% plate behind widgets and names. Without a background nothing changes.

Still opaque: album art, opaque photos uploaded as icons, plugin images with their own background and short notices. The slider fill on ESP boards is drawn by the firmware. In standalone mode, clock, weather and battery are drawn by the board itself and do not show the background.

## Turning the screen off when idle (ESP boards)
In **Settings > Board and screen**, **Turn the screen off after** turns the board screen off after 1 to 60 minutes without a touch (default: **never**). Any touch turns it back on, and that first touch does not press a button. Touches, slider drags and page swipes count as use; a touch on an empty area while the screen is on never reaches the computer and does not count. Works with ESP boards over Wi-Fi or cable, with no firmware flashing. The N4 Pro and the D200 have their own setting. While the computer is locked, **Turn the screen off** and **Screensaver** (under **When the computer locks**) take over; with **Keep the screen as it is**, the countdown goes on. It restarts on unlock. Without the computer (standalone mode) this setting does not apply.

## Tests
`npm run test:blocks` (fixed bar, blocks, templates, profiles, mixer, `pactl` parsing).
