# Plugins

Plugins for Stream Deck ESP. [Português](../PLUGINS.md) · Want to build one? See [Create a plugin](CREATE-PLUGIN.md).

**How to install:** in the app, **Settings > Third-party Plugins > Install from GitHub**, and paste the address from the table.

> **Warning:** a plugin is a program and runs on your computer with the same permissions as the app. Community ones live in their authors' repositories and **are not reviewed or maintained by us**: being listed here is no guarantee that they are safe or that they work. Install only what you trust.

**Ours are also in the Store:** **Settings > Third-party Plugins > Store** (in app versions that have that tab). Pick one and click **Install**; when there is a new version it shows **Update**.

## Store
- Only this project's plugins. Community ones are not in it: install them by address.
- The app queries the store **only when you open the tab** (or click "Refresh list"). There is no background notice, and the request carries no data or identifier of yours (GitHub sees your IP address).
- The store only installs packages from the project repository, checks the SHA-256 announced in the catalog and that the package is the chosen plugin and version. The catalog is not signed: this protects against a swapped or corrupted download, not against a compromised repository.
- Your buttons, `config.json`, `buttons.json` and certificates are kept. If the swap fails, the previous version comes back.
- The app asks for confirmation when the installed plugin came from somewhere else (another repository, `.zip`, folder) or is the Ulanzi version. A plugin with a linked source folder is left alone.
- **experimental** seal: not yet tested with a real device or account. "Requires app X": update the app first.
- With no internet, the store shows the last saved list and does not install.

## Made by us

| Plugin | What it does | Install address | Tested on | Needs an account or key |
|---|---|---|---|---|
| [Board Battery](BATTERY-PLUGIN.md) | ESP board battery, brightness, blank the screen and power off | `https://github.com/loez/stream-deck-esp/tree/main/plugins-proprios/bateria-esp.deckplugin` | ES3C28P and JC1060P470C (7"), macOS. On the 7" board the battery level is not shown yet | No |
| [Remote Player (Spotify)](../../plugins-proprios/tocador-remoto.deckplugin/README.en.md) | Controls the player and shows what is playing, for Spotify (not a Spotify product) | `https://github.com/loez/stream-deck-esp/tree/main/plugins-proprios/tocador-remoto.deckplugin` | Real Spotify Premium account, macOS; plus automated tests | Yes: Spotify Premium and your own Client ID |
| [Smart Home (Tuya)](SMART-HOME-PLUGIN.md) | Smart Life / Tuya Smart air conditioners, plugs and IR TVs (unofficial) | `https://github.com/loez/stream-deck-esp/tree/main/plugins-proprios/casa-inteligente-tuya.deckplugin` | Wi-Fi air conditioner and plug over the local network, real account and devices, macOS and MiraBox N4 Pro (2027-01-01); plus automated tests. Infrared: not tested | Yes: your own Tuya Cloud project |
| [JMGO Projector (Android TV)](JMGO-PROJECTOR-PLUGIN.md) | Power, volume and mute over the local network (unofficial) | `https://github.com/loez/stream-deck-esp/tree/main/plugins-proprios/projetor-jmgo.deckplugin` | Real JMGO projector, macOS; plus automated tests | No (on-screen pairing code) |
| [OBS Studio](../../plugins-proprios/obs.deckplugin/README.en.md) | Scenes, recording, streaming, audio and virtual camera over the OBS WebSocket (unofficial) | `https://github.com/loez/stream-deck-esp/tree/main/plugins-proprios/obs.deckplugin` | Real OBS, macOS (31 December 2026), on the JC1060P470C, the N4 Pro and the D200H; plus automated tests. Windows and Linux: not tested | No (OBS WebSocket server password) |
| [Claude Code Panel](../../plugins-proprios/claude-code-painel.deckplugin/README.en.md) | One key per Claude Code session with its live state; display only (unofficial) | `https://github.com/loez/stream-deck-esp/tree/main/plugins-proprios/claude-code-painel.deckplugin` | macOS, MiraBox N4 Pro (31 December 2026), plus automated tests. D200H, ESP32, Windows and Linux: not tested | No (install the hooks from the button settings) |
| [Soundboard](../../plugins-proprios/soundboard.deckplugin/README.en.md) | Plays your own sound files: play/stop, repeat, volume and stop all | `https://github.com/loez/stream-deck-esp/tree/main/plugins-proprios/soundboard.deckplugin` | macOS, MiraBox N4 Pro (31 December 2026), plus automated tests. D200H, ESP32, Windows and Linux: not tested | No |
| [GitHub](../../plugins-proprios/github.deckplugin/README.en.md) | Review requests, my PRs, notifications and workflow status (read-only) | `https://github.com/loez/stream-deck-esp/tree/main/plugins-proprios/github.deckplugin` | macOS, MiraBox N4 Pro (31 December 2026), plus automated tests. D200H, ESP32, Windows and Linux: not tested | `gh` login or a token |
| [Docker and ports](../../plugins-proprios/docker.deckplugin/README.en.md) | Live containers and Compose projects, start/stop the chosen one, and an alert when a local port goes down | `https://github.com/loez/stream-deck-esp/tree/main/plugins-proprios/docker.deckplugin` | macOS, MiraBox N4 Pro (31 December 2026), plus automated tests. D200H, ESP32, Windows and Linux: not tested | Docker installed (for the container keys) |
| [Voice Control (Discord)](../../plugins-proprios/controle-de-voz.deckplugin/README.en.md) | Microphone, deafen, push to talk, voice channels and volumes, for the Discord app (unofficial) | `https://github.com/loez/stream-deck-esp/tree/main/plugins-proprios/controle-de-voz.deckplugin` | Real Discord, macOS and MiraBox N4 Pro (2027-01-01): mute, deafen, push to talk, join channel and volume; plus automated tests. The rest: not tested | Yes: Discord desktop and your own Client ID |
| [Power Station](../../plugins-proprios/estacao-energia.deckplugin/README.en.md) | Battery, watts, time and outputs of power stations through the cloud, EcoFlow compatible (unofficial) | `https://github.com/loez/stream-deck-esp/tree/main/plugins-proprios/estacao-energia.deckplugin` | Real station and account, macOS and MiraBox N4 Pro (2027-01-01): battery, output watts and AC output; plus automated tests. The rest: not tested | Yes: EcoFlow developer keys, or the app's e-mail and password (unofficial mode) |

## Before using ours
- **Already installed one?** To get the new settings screens and the current icons, update the plugin: install it again from the same address in the table (it updates in place; updating only the app does not replace the plugin's files).
- **Your keys are yours and stay on your computer.** No plugin ships a key, token or account of ours: you create your own app or project in the service. What is saved is left out of the app backup. **Disconnect** or delete the plugin to drop the access; also remove it on the service website.
- **None is official** or reviewed by the brands named. Services change rules and limits without notice, and a plugin may stop working.
- **Spotify:** needs Premium and your own Client ID (not the client secret). A "Personal" app covers you and up to five people, for personal use. The login expires after **180 days** (refreshing the token does not extend it); then you sign in again ([Spotify documentation](https://developer.spotify.com/documentation/web-api/concepts/refresh-tokens), read on 30 December 2026).
- **Tuya:** the free plan has a call quota and forbids commercial use; once the quota is used up, the buttons stop until it returns ([details](SMART-HOME-PLUGIN.md)).
- **OBS Studio:** other vendors' OBS plugins are not needed; keep the OBS WebSocket server on a port other than the app's (8765). Its default is 4455.
- **Voice Control (for the Discord app):** the voice permissions are officially restricted to Discord partners (they work for the application owner and testers, and that may change). When the plugin disconnects, Discord reverts the voice settings it changed. Without an application you can use the native keyboard shortcut button.
- **Power Station:** turning an output off needs a second tap, but sequences, carousel and multi-actions also operate the device. The e-mail and password mode uses an unofficial API: it may stop working, the account may be blocked and it may go against EcoFlow's terms.
- **JMGO projector:** uses the Android TV remote protocol, which has no official specification for third-party programs.

## From the community

| Plugin | What it does | Author | Install address | Systems and devices tested | Needs an account or key |
|---|---|---|---|---|---|
| *None yet. Yours could be the first.* | | | | | |

## Getting listed

The plugin must:
- be in a **public** GitHub repository with an open-source **license**;
- install from its address (with `plugin.json` and, if it has dependencies, `node_modules` included — see [Create a plugin](CREATE-PLUGIN.md));
- **not** ship keys, tokens, passwords or personal data in the code;
- **not** present itself as official for a brand, or use icons you cannot distribute;
- say which systems and devices it was tested on.

**[Submit my plugin](https://github.com/loez/stream-deck-esp/issues/new?template=plugin.yml)** (a GitHub form). If you prefer, open a pull request adding your row to the table. We may decline or remove a plugin that does not follow these rules.
