# Third-party notices / Avisos de terceiros

Stream Deck ESP is MIT-licensed (see `LICENSE`). It includes or depends on the following third-party work.

## Bundled in this repository
| Component | License | Where |
|---|---|---|
| **Montserrat Medium** font (The Montserrat Project Authors) | SIL Open Font License 1.1 | `node/assets/montserrat.ttf`, `include/montserrat_ttf.h` (converted for the firmware); license text: `node/assets/LICENSES/Montserrat-OFL.txt` |
| **Lucide** icons (Lucide Contributors; includes some Feather icons, MIT) | ISC | `node/assets/icones/lucide.json`; license: `node/assets/icones/LICENSES/LUCIDE-LICENSE.txt` |
| **Simple Icons** brand logos (Simple Icons Collaborators) | CC0 1.0 | `node/assets/icones/simple.json`; license: `node/assets/icones/LICENSES/SIMPLE-ICONS-LICENSE.md` |
| **Spotify icon** (Spotify AB), official file from its design guidelines, unmodified | Spotify trademark; **not** MIT; used only for attribution | `plugins-proprios/tocador-remoto.deckplugin/resources/spotify-icon-white.png` |

The brand logos are trademarks of their respective owners; they are included only so users can pick them as button images. Use is at the user's own responsibility.

## Downloaded at build time (not stored here)
- **LVGL** (MIT) and **ArduinoJson** (MIT), through PlatformIO (`platformio.ini`); Arduino-ESP32 / ESP-IDF (LGPL/Apache-2.0).
- **npm packages** (see `node/package.json`, `app/package.json`): `@napi-rs/canvas`, `bonjour-service`, `node-hid` (with HIDAPI), `omggif`, `opentype.js`, `pngjs`, `serialport`, `ws`, `electron` and `@electron/packager` — all MIT or compatible licenses.

## Protocol references (MiraBox N4 Pro)
The N4 Pro support was written from scratch. Community projects and the vendor SDK were consulted for the USB protocol; no code from them is included. The list, with licenses, is in [docs/en/N4PRO.md](docs/en/N4PRO.md#references).

## Protocol references (Ulanzi D200 / D200H)
The D200 support was written from scratch. Community projects (MIT, Apache-2.0 and, for protocol facts only, GPL/AGPL or unlicensed ones) and a read-only analysis of the official Ulanzi Studio application were consulted for the USB protocol; no code or assets from any of them are included. The full list, with licenses, is in [docs/en/D200.md](docs/en/D200.md#references).

## Trademarks
"Stream Deck" is a trademark of Corsair Memory, Inc. / Elgato; "Ulanzi" is a trademark of its owner. This project is an independent, community project, **not affiliated with, endorsed or sponsored by** Elgato, Corsair or Ulanzi. The optional MiraBox N4 Pro support is an independent implementation, not affiliated with MiraBox; no vendor SDK, code or binaries are included. The optional Ulanzi D200 support is an independent implementation over USB, not affiliated with Ulanzi. Plugins made for Ulanzi Studio can be imported only for compatibility; no Ulanzi code or assets are distributed here.
