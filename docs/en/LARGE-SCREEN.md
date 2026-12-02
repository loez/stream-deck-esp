# Large screen: fixed bar, blocks, templates, per-app profiles and mixer

*[Português](../TELA-GRANDE.md)*

On a screen like the Guition JC1060P470C (7", grid up to 8x6 = 48 buttons) there is room for a lot more. Everything below is server-side configuration: **no new firmware**, the board just receives buttons (merged and sliders, as always).

## Fixed bar
A row (bottom or top) or column (left or right) of the grid that shows on **every page**: navigation, volume, mute, "Home"...
- Turn it on in **Settings → grid → Fixed bar**. Click one of its buttons to edit (the bar is a hidden page, edited like any other; buttons can be merged **along** it).
- Page buttons that sat in that area stay saved and **come back** if the bar is turned off.
- The bar's images are not downloaded again on every page change.
- It does not apply in standalone mode (the board shows only the page chosen there).

## Ready-made blocks
Select an **empty** button and pick a "Ready-made block" (bar under the grid): clock 2x2, weather 2x2, Now playing 3x3, resource monitor, notifications, volume/brightness (tall or wide slider) and the **audio mixer**. The server uses the largest size that fits from that corner and never covers the fixed bar.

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

## Tests
`npm run test:blocks` (fixed bar, blocks, templates, profiles, mixer, `pactl` parsing).
