# Profiles per board

*[Português](../PERFIS.md)*

A **profile** is a set of pages with its own grid (columns, rows, font). Each **board screen size** uses one profile: the ES3C28P (320x240) and the 7" Guition (1024x600), for example, can each have their own. Only one board is connected at a time; when you swap boards the server swaps profiles by itself.

## How it works
- **First time:** the configuration you already had becomes the **Principal** profile and is tied to the board that used it.
- **A board of another size connects:** the server builds a **copy** of the profile in use for its grid. The original is not changed.
  - What already fits the grid stays where it is. On pages where something does not fit, buttons with content are **repositioned in order** into the first free spots (large merged buttons are shrunk to what the grid allows).
  - The server tries the comfortable grid (4x2 on the ES3C28P) and, if that is not enough, the largest one the minimum finger size allows (for example 4x4).
- **Still does not fit:** the board gets an **empty profile** of its size and the page shows a warning with the page, how many buttons it has and how many fit. Build the buttons in that profile (or remove buttons from the original and use "Use on this board" again).
- **Going back to a known board** uses the same profile as before (no new one is created).

## Managing (Settings → Profiles)
- **Use on this board:** ties an existing profile to the connected board. If it is for another screen size it becomes a compacted copy; if it does not fit, the error asks you to create a new profile.
- **New profile:** empty, or a copy of another (compacted for the connected board).
- **Rename** (edit the name) and **delete** (you cannot delete the profile in use or the last one left).
- At most 12 profiles.

## Backup and import
- The background (image, GIF or video) belongs to the profile: "All pages" means the pages of the profile in use. Backups include the backgrounds.
- [Per-button background](LARGE-SCREEN.md#button-background) images are included in backups too.
- The text of [Run command](COMMANDS.md) actions and the path of "Open file or folder" actions are included in backups, **even without secrets**. On import, the page lists these actions and removes them unless you confirm.
- **Export** saves only the profile in use (buttons, pages, images and grid) and records which profile and which screen it came from. Other profiles, plugins and standalone mode are not included.
- **Import** fits the backup to the connected board's grid with the same rule as profiles: what fits stays where it is, the rest is repositioned in order. If it **does not fit**, the import is **refused** (nothing changes) and the page lists which pages did not fit and how many buttons they have; import again with the original-size board connected.
- A backup with a [carousel](CAROUSEL.md) is exported as version 2, which older app versions reject.
- Two modes: **Replace the profile in use** (a copy of it is saved in `backups/` first) or **Import as a new profile** (creates a profile named after the backup and uses it on this board).
- Backups made before profiles still work (they just carry no profile name).
- **Without secrets** (the default) these are left out: the Home Assistant token, the MQTT password, plugin settings and webhook headers named like secrets, and user/password or keys in URLs. The webhook address (path included) and body, "Type text" text and commands are saved as they are: check before sharing.
- Before each import a copy of the profile in use, **with secrets**, is saved in `backups/` (the last 5 are kept).

## Corrupted file
If `config.json` or `profiles.json` cannot be read (truncated file, hand editing), it is renamed to `<name>.corrompido-<date>`, the last good save (`<name>.bak`) comes back and the page tells you. With no good copy, the configuration starts from scratch (or the profile list is rebuilt from the folders in `profiles/`). While a `.corrompido-*` file exists in the data folder, the app does not delete unused images: once you have recovered what you need, delete it.

## Details
- Files: the Principal profile stays in `config.json` and `settings.json`; the others live in `profiles/<id>/`; the board→profile links and the active profile are in `profiles.json` (all in the data folder).
- The language belongs to the app, not the profile. Plugins, standalone mode and tokens are app-wide.
- Copying a profile copies the uploaded images (each profile has its own files).

## MiraBox N4 Pro
The N4 has pages, profiles and backups **separate** from the ESP boards (in the `n4/` subfolder of the data folder). Pick **N4 Pro** at the top of the configuration page to edit them; the board profile is not affected.

## Copy and duplicate buttons and pages
- **Button:** the panel header has **Copy**, **Duplicate** (to a free position on the same page) and, after copying, **Paste**; an empty button shows "Paste copied button". Shortcuts: ⌘/Ctrl+C and ⌘/Ctrl+V with the button selected. A non-empty destination asks for confirmation and is replaced entirely.
- **Page:** the tab menu has **Duplicate** and **Copy**; the **+** menu then offers "Paste page". Pasting works on another page, profile or device (ESP, N4 Pro, D200).
- Copied along: title, color, image, background, "on hold", carousel, merged size (when it fits) and the subfolder with everything in it. The copy is a snapshot: changing the original later does not change what gets pasted. It lives in memory only (gone when the app closes).
- On the ESP/P4 board, buttons stored outside the current grid (reduced grid) go along and stay stored. When pasting on another device, those that do not exist there are left out, with a notice.
- What the destination does not support is refused or dropped, with a notice: sliders on the D200 or on an N4 key, a tap action on a knob turn, per-button background on N4/D200, "on hold" on turn/swipe. On the N4, copying a knob copies only the selected control (turn **or** press).
- Plugin actions get a new identity, with their settings copied (a plugin that keeps data outside them, by identity, starts without it). A "go to page" pointing to a page that does not exist at the destination is left without one. Apps bound to the page are not copied.
- Pasted "Run command" and "Open file or folder" actions still require the same permission.
