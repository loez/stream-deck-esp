# Stream Deck ESP plugin protocol (v2) and SDK

*[Português](../PROTOCOLO-PLUGIN.md)*

This document defines **what a plugin can do** and how it talks to the app. The **SDK** (`sdk/deck-plugin.mjs`, for the plugin service, and `/deck-ui.js`, for the configuration screen) is the way to write plugins;
the protocol below is what it speaks to the host (the server, `node/src/plugins.ts`, encoding in `node/src/plugin-protocol.ts`). Folder layout, manifest, installation (GitHub URL, .zip), hot reload, local HTTP and recipes: [CREATE-PLUGIN.md](CREATE-PLUGIN.md).

> **Independence (plugins).** As far as plugins go, nothing in the project depends on the Ulanzi Studio SDK or protocol (USB support for the [D200](D200.md) device is a separate thing: a community-documented protocol). The host only knows internal events; our own language (this one, v2) and the **legacy Ulanzi** one become the same events.
> The legacy language is still accepted **only to import and run plugins made for Ulanzi Studio** (section 7).

## 1. Concepts
- **Plugin**: a `*.deckplugin` folder with `plugin.json` and a Node service (`main`). The host starts it when any button uses one of its actions and restarts it if it crashes.
- **Action**: what a button does (declared in `actions` of `plugin.json`). **Button**: an assignment of an action to a position; identified by its **`id`** (the assignment id, a UUID the host keeps in `config.json` together with the settings). `key` = `column_row`.
- **Key or knob** (devices with knobs, such as the MiraBox N4 Pro): each action declares `controllers` in `plugin.json` (`["Keypad"]`, the default; `["Encoder"]`; or both). Keys and touch-strip segments require `Keypad`; a knob requires `Encoder`. Pressing the knob belongs to the same instance as turning it (assigning a plugin to a knob clears the press action that was there; you can set another one afterwards, and it then takes over the press). On those devices, outside the keys, `key` is `i_2` (strip), `i_3` (knob) or `i_4` (swipe).
- **Button settings** (`settings`): JSON saved by the host per button. **Global settings**: JSON per plugin. Secrets: a `config.json` file in the plugin folder (0600, never served).
- **Configuration screen (UI)**: optional HTML per action (`ui` in `plugin.json`), opened in an iframe of the app's page.

## 2. Service SDK (`sdk/deck-plugin.mjs`)
Copy the file into the plugin (the app does not run `npm install`). Zero dependencies.

```js
import { Plugin } from './deck-plugin.mjs';
const plugin = new Plugin();            // address/port: process arguments; id: plugin.json of the current folder
plugin.action('counter', {              // short name (what comes after the last dot of the action id) or the full id
  onAdd:      (b) => {},                // button appeared (b.settings = saved settings)
  onRemove:   (b) => {},
  onPress:    (b) => {},                // tap; onDown/onUp = press/release (when they arrive: CREATE-PLUGIN.md, 6.1)
  onRotate:   (b, ticks, pressed) => {}, // knob turned (ticks > 0 = clockwise); b.controller === 'Encoder'
  onSettings: (b, settings) => {},      // the button's settings changed
  onActive:   (b, active) => {},        // the button became visible or left the screen (pause expensive work when false)
  onMessage:  (b, payload) => {},       // message from the configuration screen
});
```
Handlers may be `async`; an error inside them goes to the plugin log and does **not** bring the service down.

| Object | Member | What it does |
|---|---|---|
| `Button` | `id`, `action`, `key`, `controller`, `settings`, `state`, `active` | `state` is free space for you (not persisted) |
| | `set({ image, imageFile, gif, gifFile, state, text })` | changes icon/text; whatever you don't pass stays as it was |
| | `toast(msg)` · `alert()` | short notice · marks the button as failed (section 2.2) |
| | `save(settings)` | stores the button's settings (persists; calls `onSettings` here and on the screen) |
| | `sendToUI(payload)` | sends a message to this button's open configuration screen |
| `Plugin` | `list([action])` | all assigned buttons, visible or not (`b.active`) |
| | `on(event, fn)` · `watchApps(apps)` | computer events (section 2.1) |
| | `onGlobalSettings(fn)` | the global settings changed or were read |
| | `getGlobal()` → Promise · `setGlobal(obj)` | the plugin's global settings |
| | `openUrl(url[, params])` · `hotkey('cmd+shift+4')` | open an http/https address · shortcut (`cmd` becomes Ctrl outside the Mac) |
| | `language` · `log(msg, level)` · `ready` · `onClose` | app language (`'pt-BR'` or `'en'`, comes in `argv[4]`) · plugin log · connection promise · the default is to exit together with the host |

`image` accepts a data URI (PNG/JPG/GIF/SVG) or a PNG `Buffer`; `gif` accepts base64 or a `Buffer` (animates the button); `*File` are paths inside the plugin folder. Square icon, 144x144 by default.
`text` (with `\n`) is drawn **by the host** over the icon, only if the user ticked "show plugin text" on the button. Re-sending the same icon costs nothing; don't send `set` at a high frequency.

### 2.1 Computer events (optional)
A plugin only receives what it **declares** in `events` in `plugin.json`. A plugin that declares nothing receives nothing, and with nobody interested the app checks nothing extra.
```json
{ "events": ["lock", "unlock", "suspend", "resume", "frontApp", "appLaunch", "appExit"],
  "apps": ["com.spotify.client", "spotify.exe", "spotify"] }
```
```js
plugin.on('lock', () => {});                       // also: 'unlock', 'suspend', 'resume'
plugin.on('frontApp', (app) => {});                // app = { id, name }
plugin.on('appLaunch', (app) => {});               // app.id = the item of your list that matched
plugin.on('appExit', (app) => {});
plugin.watchApps(['obs', 'obs64.exe', 'com.obsproject.obs-studio']);   // changes the list (replaces "apps"; up to 32)
```
| Event | When | On connect |
|---|---|---|
| `lock` · `unlock` | the screen was locked · unlocked | `lock` if it is already locked |
| `suspend` · `resume` | the computer is about to sleep · woke up (`suspend` may not arrive in time) | nothing |
| `frontApp` | the focused app changed | the app in front |
| `appLaunch` · `appExit` | an app **on your list** opened · closed (checked every 3 s) | `appLaunch` for each one already open |

Only the app's identifier and name are sent, **never the window title**. Events are notifications: a plugin only receives them while it is running (some button uses one of its actions).

**How to identify an app** (case-insensitive; list the name for each system you want to support):

| System | `frontApp` (`id`) | `appLaunch`/`appExit` match | Notes |
|---|---|---|---|
| macOS | bundle id (`com.spotify.client`) | bundle id or app name | system applications only (not terminal commands) |
| Windows | `spotify.exe` | process name, with or without `.exe` | a background (tray) process counts as open |
| Linux | window class (`spotify`) | process or executable name (read from `/proc`) | the two names may differ (e.g. `google-chrome` and `chrome`) |

Where it cannot be done:
- `lock`, `unlock`, `suspend` and `resume` come from the **desktop app**: with the standalone server (`npm start`) they do not exist. On Linux, locking depends on D-Bus (see [PLATFORMS.md](PLATFORMS.md)).
- `frontApp` uses the same detection as per-app page switching. On Linux with Wayland it needs `kdotool`, `hyprctl` or `swaymsg`; on **GNOME Wayland it does not work** for native Wayland apps (at most XWayland apps show up, and there is no notice when focus leaves them for a native app). `appLaunch`/`appExit` work in any Linux environment.

**Test status:** events pass the automated tests (simulated readings for each system and the real server). They have **not been checked** with a real lock and sleep, nor on a Windows machine or a Linux desktop.

### 2.2 Where `toast` and `alert` show up
Both go away on their own; the text is up to 90 characters. `alert` is the red notice (with no `toast` along with it, the text is "the plugin reported a failure").

- **Answer to a tap** (arrives within 700 ms of `run`): becomes the result of the tap. With `alert`, the tap counts as failed (a sequence stops there, unless "continue" is set; the subfolder does not go back on its own).
- **Later, or with no tap** (slow network reply, knob turn, message from the settings screen): `alert` marks the button named by `id`; `toast`, which carries no `id`, goes to the plugin's last touched button (or the first one on screen).

| Where | Answer to a tap | Outside a tap |
|---|---|---|
| N4 Pro and D200H | band on the key or strip section (~1.5 s), red on failure | the same band, for 4 s |
| ESP32 board (3.5" and 7") | text notice and green or red border on the button | band over the button image for 4 s (arrives on the next poll, ~1.5 s; a GIF pauses meanwhile) |
| Configuration page | notice at the bottom (red on failure) | the same, plus the band on the button preview |

Button not on screen (another page): only the configuration page shows it. The N4 LEDs do not change.

## 3. Configuration screen SDK (`/deck-ui.js`)
The app serves this script; the plugin's page only includes it. It receives `port`, `address`, `id`, `plugin`, `action`, `key`, `language` in the URL (on devices with knobs, also `controller` and `device`; on the object: `ui.controller`).
```html
<script src="/deck-ui.js"></script>
<script>
  const ui = new DeckUI();
  ui.onSettings((s) => { /* fill the form with the button's settings (now and whenever they change) */ });
  ui.onMessage((payload) => { /* message from the service (b.sendToUI) */ });
  ui.save({ color: 'blue' });     // stores the button's settings
  ui.send({ type: 'test' });      // sends to the service (the button's onMessage)
  // ui.getGlobal() -> Promise · ui.setGlobal(obj) · ui.onGlobalSettings(fn) · ui.controller / ui.device
  // · ui.ready · ui.id / ui.language
</script>
```
The screen can only act on its **own** button (the host ignores the `id` it sends in messages).

### 3.1 Theme and screen height (`data-deck-kit`)
When serving a plugin's HTML, the app applies its dark theme (the plugin's file is not changed):

| The screen | What the app does |
|---|---|
| has `data-deck-kit` on the `<html>` tag | nothing: the screen ships its own theme |
| uses `uspi-` or `sdpi-` classes (Ulanzi format) | adds `/pi-theme.css` and `/pi-legacy.css` at the end of `<head>`, on top of its CSS |
| any other | adds `/pi-theme.css` at the start of `<head>`, as a base; the plugin's CSS still applies |

UTF-16 files are served as they are. The screen's frame follows the height of its content (90 to 3000 px).

Our plugins use `<html data-deck-kit>` and ship copies of `node/web/pi-theme.css` (as `pi/theme.css`) and `node/web/pi-kit.js` (as `pi/kit.js`), so they look the same on an older app too. `pi-kit.js` is optional and the app does not serve it: it provides `DeckKit()`, with `data-pt`/`data-en` texts, the "Saved" notice, a status line and a two-click confirm button. `npm run test:pi-theme` checks the copies.

## 4. The v2 wire (what the SDK sends and receives)
WebSocket `ws://127.0.0.1:<port>` (the port comes from `argv[3]`), JSON messages `{type, ...}`. No echo/acknowledgement. The button is always `id` (plus `action` and `key` in the host's messages; `controller` on devices with knobs).
On a knob: press = `button.down`, release = `button.up`, with `button.press` before the `up` only if the action also lists `Keypad` and the knob was not turned while held.

**Registration** (first message): service `{type:'hello', protocol:2, role:'plugin', plugin:<id from plugin.json>}`; screen `{type:'hello', protocol:2, role:'ui', id:<button id>}`.

| Host → service | Becomes in the SDK |
|---|---|
| `button.add {id, action, key, settings}` | `onAdd` |
| `button.remove {id, action, key}` | `onRemove` |
| `button.down` · `button.press {settings}` · `button.up` (in this order; when each one arrives depends on the device: CREATE-PLUGIN.md, 6.1) | `onDown` · `onPress` · `onUp` |
| `button.rotate {ticks, pressed}` (knob) | `onRotate` |
| `button.active {active}` | `onActive` |
| `button.settings {settings}` (someone saved) | `onSettings` |
| `message {payload}` (from the screen) | `onMessage` |
| `global.settings {settings}` (reply to `global.get`, and on every `global.set`, from the service or a screen) | resolves `getGlobal()` and calls `onGlobalSettings` |
| `event {event, app?}` (only for those who declared it; section 2.1) | `on(event, …)` |

| Service → host | Comes from |
|---|---|
| `button.set {id, image:{data \| file \| gif \| gifFile \| state}, text}` — the button's full state; `state` = index into `states` of `plugin.json` | `Button.set` |
| `toast {message}` · `button.alert {id}` (section 2.2) | `toast()` · `alert()` |
| `button.settings.save {id, settings}` · `button.settings.get {id}` | `save()` |
| `ui.send {id, payload}` (to the screen) | `sendToUI()` |
| `global.get` · `global.set {settings}` | `getGlobal()` · `setGlobal()` |
| `open {url, params}` · `hotkey {keys}` · `log {level, message}` | `openUrl()` · `hotkey()` · `log()` |
| `apps.watch {apps}` (only with `appLaunch`/`appExit` declared) | `watchApps()` |

| Screen → host | Host → screen |
|---|---|
| `button.settings.save {settings}` · `button.settings.get` | `button.settings {settings}` (on open and on every change) |
| `plugin.send {payload}` (to the service) | `message {payload}` (from the service) |
| `global.get` · `global.set {settings}` | `global.settings {settings}` |

## 5. Host guarantees and limits
- WebSocket on 127.0.0.1 only; pages only with the app's own `Origin`; **one connection per plugin** (the first wins) and only from plugins the app itself started.
- Plugins run with the user's permissions: import only those you trust. Node only (24).
- Plugin files are served only from inside its folder and never `config.json`, `devices.json`, `channels.json`, `buttons.json`, `*.pem`, `package*.json`.

## 6. Changing versions
`protocol: 2` in the `hello`. Compatible changes (new fields) do not change the number; the host ignores fields it does not know.

## 7. Ulanzi Studio plugins (legacy, kept for compatibility)
The app **still imports and runs plugins made for Ulanzi Studio** (a `*.ulanziPlugin` folder with `manifest.json`, a Node service, a screen using their library). They speak the old language
(`{cmd, uuid, key, actionid}`), which the host translates into the same internal events (`node/src/plugin-protocol.ts`: `decodeUlanzi`/`encodeUlanzi`). The first message (`connected` instead of `hello`) selects the language.
None of this is used by the project's own plugins. Two levels of use:

1. **Direct (changing nothing):** import the plugin; it runs as in Ulanzi Studio, with its SDK inside the folder.
2. **Adapted (without the Ulanzi SDK):** `sdk/ulanzi-compat.mjs` implements the `UlanziApi` class (the one from `plugin-common-node`) and the Ulanzi-style connection (`UlanziBridge`) **on top of our SDK**. The script only swaps the import:
```
node sdk/adaptar-plugin.mjs "<plugin-folder>"             # copies the SDK to <plugin>/deck-sdk/ and swaps the imports (keeps <file>.pre-deck-sdk)
node sdk/adaptar-plugin.mjs "<plugin-folder>" --desfazer   # back to the original ("undo")
node sdk/adaptar-plugin.mjs "<plugin-folder>" --refazer    # restores the .pre-deck-sdk copy and adapts again ("redo"; if the plugin was updated since, that copy is stale: use --atualizar)
```
**Bundled** plugins (a minified `.js` with the Ulanzi SDK embedded, like **Spotify**): the script only swaps the host-client class inside the bundle for one built on our SDK. The patch is tied to the exact text of the original snippet:
on a different version of the plugin it **changes nothing** and warns. There is no automated test of the patch (only the check with the real plugin); when updating Spotify, re-import and run the script again.
**Configuration screens (HTML):** `node sdk/migrar-tela.mjs "<plugin-folder>" [--desfazer]` swaps Ulanzi's browser library (`libs/js/ulanziApi.js` and friends) for our `/deck-ui.js` (keeps `<file>.pre-deck-ui`; it only edits the installed copy and the screen stops working in Ulanzi Studio; if a call is left that the script does not know how to swap, it writes nothing).
Applied to real plugins and checked in a real browser (open, read what the service returns, save and see it in `config.json`). Screens that still use Ulanzi's library (e.g. Spotify's 14 pages, minified bundles) stay on the legacy language, which the host serves from inside the plugin folder.
In v2, the screen that saved does **not** receive its own echo (only the service and the button's other screens): otherwise the form would jump back while the user types.
Legacy coverage: add/run/clear/setactive/settings/globals/screen messages, icon types 0-4, toast, hotkey, openurl, log and, on devices with knobs, `dialdown`, `dialup` and `dialrotate` (`rotateEvent`: `left`, `right`, `hold-left`, `hold-right`; one per step), with `controller` in the messages. `selectdialog`, `openview` and encoder layouts (`$UA1` etc.) do not exist here: a knob shows image and text only.

**Plugin adapted before knob support:** turns do not reach it until you update the SDK copy inside it:
```
node sdk/adaptar-plugin.mjs "<plugin-folder>" --atualizar   # only replaces deck-sdk/; the plugin's code is not touched ("update")
```

## 8. Tests
- `cd node && npm run test:sdk` — the SDK against a fake host and the `ulanzi-compat` layer (37 checks, including the screen SDK and the example plugin).
- `npm run test:deck` — the real host with protocol v2: a plugin written with the SDK, a simulated screen, button and global settings, security (forged id, Origin, second connection, another button's id), import and removal (39 checks).
- `npm run test:plugins` — the real host with a fake plugin in Ulanzi's legacy language (98 checks).
- `npm run test:pi-theme` — configuration screen theme: copies identical to the source and where the app adds it.
- `npm run test:plugin-events` — computer events: nothing is checked with nobody interested, each system's reading, and the real server with plugins that declare them or not.
Examples: `docs/exemplo-plugin/ola-mundo.deckplugin` (a counter for key and knob, with a configuration screen) and `plugins-proprios/bateria-esp.deckplugin` (a real plugin).
