# Contributing / Contribuindo

Thanks for helping! Issues and pull requests are welcome, in English or Portuguese.

## Setup
```bash
cd node && npm ci            # server (Node 22+; runs .ts directly)
cd ../app && npm ci          # Electron app (optional)
pip install platformio       # firmware
```

## Branches (Git Flow)
| Branch | Starts from | Merges into | Use |
|---|---|---|---|
| `main` | | | released versions only; tags `vX.Y.Z` |
| `develop` | `main` | | next version; **open pull requests here** |
| `feature/<name>` | `develop` | `develop` | new features and non-urgent fixes |
| `release/X.Y.Z` | `develop` | `main` and `develop` | version bump and final fixes |
| `hotfix/X.Y.Z` | `main` | `main` and `develop` | urgent fix to a released version |

CI runs only for `main` (push or pull request), so run the checks below locally before opening a PR to `develop`. / O CI só roda na `main`.

### Versions / Versões
Every push to `main` runs CI and, if there is something to release, picks the number from the commit messages since the last tag, updates `app/package.json`, tags, publishes and merges back into `develop`. Never bump or tag by hand. A push to `main` that changes `plugins-proprios/` also republishes the plugin store (workflow `loja`, no app version). Only commits that change the app or the firmware (`app/`, `node/src`, `node/web`, `node/assets`, `src/`, `include/`, `platformio.ini`) count: a plugin-only or docs-only change reaches `main` without a new version. / Só contam commits que mudam o app ou o firmware. / Cada push na `main` gera a versão sozinho; não mude o número nem crie tag à mão.

| Commit | Version / Versão |
|---|---|
| `fix:`, `perf:` | patch |
| `feat:` | minor |
| `type!:` or `BREAKING CHANGE:` | major |
| `docs:`, `ci:`, `chore:`, `test:`, `refactor:` | no release / não publica |

Finish releases and hotfixes without a tag: `git flow release finish -n X`, `git flow hotfix finish -n X`.

Merges are merge commits (`--no-ff`). / Abra pull requests para a `develop`; a `main` só recebe releases e hotfixes.

## Before opening a PR
- `cd node && npm run typecheck && npm run test:ci` must pass. `npm test` (full suite) needs macOS.
- Firmware changes: `pio run` must compile. Anything touching the board needs to be tested on hardware — say in the PR what you tested on which board.
- **Every user-visible string** goes through `tr()` (server) / `t()` (page) and gets an English entry in `node/src/locales/en.ts`; `npm run test:i18n` checks the page. Portuguese text is the translation key (see `docs/TRADUCAO.md`).
- **Everything system-specific** (open app, hotkeys, media, focused app) goes through `node/src/platform/{mac,win,linux}.ts`; never call `open`/`osascript`/`xdotool` elsewhere. Verify effects, not only exit codes (macOS simulated media keys return "ok" and do nothing).
- Plugins must not depend on the Ulanzi SDK or plugin protocol; Ulanzi plugins are supported only through the compatibility layer. (The D200 USB protocol in `node/src/d200/` is a separate thing: it talks to the device.)
- No secrets, personal data, flash dumps (`*.bin`) or your `data/` folder in commits.

## Kinds of device / Tipos de aparelho
The project drives ESP32 boards, the MiraBox N4 Pro and the Ulanzi D200/D200H. Every new or changed feature must be considered for all of them (say so in the PR). Without the hardware, test with `DECK_N4=mock` and `DECK_D200=mock`. / Toda mudança deve considerar as placas ESP32, o N4 Pro e o D200/D200H.

Reports from a **D200** (without the USB hub) and from Windows or Linux are especially welcome. / Relatos de um **D200** (sem o hub USB) e de Windows ou Linux são muito bem-vindos.

## New board?
See `docs/en/ADAPT-BOARD.md` and add `docs/hardware/<BOARD>.md` (pins, panel quirks, touch calibration, photos).

## Layout
`src/`, `include/`, `platformio.ini` firmware · `node/` server + configuration page + tests · `app/` Electron app · `sdk/` plugin SDK · `docs/` documentation · `tools/` bench tools.
