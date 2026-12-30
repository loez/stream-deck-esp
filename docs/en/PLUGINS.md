# Plugins

Plugins for Stream Deck ESP. [Português](../PLUGINS.md) · Want to build one? See [Create a plugin](CREATE-PLUGIN.md).

**How to install:** in the app, **Settings > Third-party Plugins > Install from GitHub**, and paste the address from the table.

> **Warning:** a plugin is a program and runs on your computer with the same permissions as the app. Community ones live in their authors' repositories and **are not reviewed or maintained by us**: being listed here is no guarantee that they are safe or that they work. Install only what you trust.

## Made by us

| Plugin | What it does | Install address | Tested on | Needs an account or key |
|---|---|---|---|---|
| [Board Battery](BATTERY-PLUGIN.md) | ESP board battery, brightness, blank the screen and power off | `https://github.com/loez/stream-deck-esp/tree/main/plugins-proprios/bateria-esp.deckplugin` | ES3C28P and JC1060P470C (7"), macOS. On the 7" board the battery level is not shown yet | No |
| [Remote Player](../../plugins-proprios/tocador-remoto.deckplugin/README.en.md) | Controls the player and shows what is playing, for Spotify (not a Spotify product) | `https://github.com/loez/stream-deck-esp/tree/main/plugins-proprios/tocador-remoto.deckplugin` | Automated tests on macOS against a fake server only; not yet tested with a real account or on a device | Yes: Spotify Premium and your own Client ID |
| [Smart Home (Tuya)](SMART-HOME-PLUGIN.md) | Smart Life / Tuya Smart air conditioners, plugs and IR TVs (unofficial) | `https://github.com/loez/stream-deck-esp/tree/main/plugins-proprios/casa-inteligente-tuya.deckplugin` | **Not tested** with a real account or devices; automated tests with a fake server only | Yes: your own Tuya Cloud project |
| [JMGO Projector (Android TV)](JMGO-PROJECTOR-PLUGIN.md) | Power, volume and mute over the local network (unofficial) | `https://github.com/loez/stream-deck-esp/tree/main/plugins-proprios/projetor-jmgo.deckplugin` | Real JMGO projector, macOS; plus automated tests | No (on-screen pairing code) |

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
