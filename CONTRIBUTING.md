# Contributing / Contribuindo

Thanks for helping! Issues and pull requests are welcome, in English or Portuguese.

## Setup
```bash
cd node && npm ci            # server (Node 22+; runs .ts directly)
cd ../app && npm ci          # Electron app (optional)
pip install platformio       # firmware
```

## Before opening a PR
- `cd node && npm run typecheck && npm run test:ci` must pass. `npm test` (full suite) needs macOS.
- Firmware changes: `pio run` must compile. Anything touching the board needs to be tested on hardware — say in the PR what you tested on which board.
- **Every user-visible string** goes through `tr()` (server) / `t()` (page) and gets an English entry in `node/src/locales/en.ts`; `npm run test:i18n` checks the page. Portuguese text is the translation key (see `docs/TRADUCAO.md`).
- **Everything system-specific** (open app, hotkeys, media, focused app) goes through `node/src/platform/{mac,win,linux}.ts`; never call `open`/`osascript`/`xdotool` elsewhere. Verify effects, not only exit codes (macOS simulated media keys return "ok" and do nothing).
- Don't make the project depend on the Ulanzi SDK/protocol; Ulanzi plugins are supported only through the compatibility layer.
- No secrets, personal data, flash dumps (`*.bin`) or your `data/` folder in commits.

## Two kinds of device / Dois tipos de aparelho
The project drives ESP32 boards and the MiraBox N4 Pro. Every new or changed feature must be considered for both (say so in the PR); test the N4 without hardware with `DECK_N4=mock`. / Toda mudança deve considerar as placas ESP32 e o N4 Pro.

## New board?
See `docs/en/ADAPT-BOARD.md` and add `docs/hardware/<BOARD>.md` (pins, panel quirks, touch calibration, photos).

## Layout
`src/`, `include/`, `platformio.ini` firmware · `node/` server + configuration page + tests · `app/` Electron app · `sdk/` plugin SDK · `docs/` documentation · `tools/` bench tools.
