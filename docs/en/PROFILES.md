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

## Details
- Files: the Principal profile stays in `config.json` and `settings.json`; the others live in `profiles/<id>/`; the board→profile links and the active profile are in `profiles.json` (all in the data folder).
- The language belongs to the app, not the profile. Plugins, standalone mode, tokens and backup are app-wide; **backup exports and imports only the profile in use**.
- Copying a profile copies the uploaded images (each profile has its own files).
