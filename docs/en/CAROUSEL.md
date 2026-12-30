# Carousel (several screens on one button)

🇧🇷 [Português](../CARROSSEL.md)

One button can switch between **2 to 8** widgets (Clock, Weather, Now playing, Notifications), Resource Monitor readings and plugin actions. It is optional: without a carousel nothing changes.

## Creating one
Select a button that already has a widget, the monitor or a plugin and use the **Carousel (optional)** block: **+ Add item** or drag from the library. In the list: click to edit an item, drag (or Alt+↑/↓) to reorder, ✕ to remove. Each item has its own title and, for plugins, its own settings screen (the same action can appear twice with different settings). Adding, removing and reordering are saved at once; title, options and the switching mode are saved with **Save**.

A carousel has no custom image, icon or color (each item draws its own screen); the background image still applies where it exists. Dots on the button show which item is visible. Shortcuts, apps and other actions **cannot** be added: to cycle those use "Multiple actions (Cycle)".

## Switching items
| Option | Tap | Hold (about half a second) |
|---|---|---|
| On tap (default) | next item | runs the visible item's action |
| On hold | runs the visible item's action | next item |
| Automatically only | runs the visible item's action | runs the visible item's action |

"Switch automatically every X seconds" (minimum 5) can be turned on as well, and is required for "Automatically only". It only counts on the page the device is showing and never while the key is held. An item whose plugin is uninstalled or failing is skipped and kept. On ESP boards, which poll the computer, a tap right after an automatic switch (before the new image reaches the screen, or within half a second of it) runs the item you were still seeing.

With "On tap", holding sends the plugin a complete press: the plugin's own long press does not happen.

## Devices
- **ESP board:** any button, merged ones included; no new firmware needed. In [standalone mode](STANDALONE-MODE.md) only item 1 is shown.
- **MiraBox N4 Pro:** keys and touch strip zones (not knobs). The strip has no hold: an "On hold" carousel moved there switches on tap.
- **Ulanzi D200:** keys, wide window and fixed bar.

Tested on hardware on macOS (by the project author: MiraBox N4 Pro, Ulanzi D200H and the 7" ESP32-P4 board) and on Linux (Manjaro / KDE Plasma Wayland, by a contributor: Ulanzi D200, in the wide window with the resource monitor and a native plugin).

## Keeping plugin settings safe
- Switching, moving, reordering or saving the page does not change any item's settings.
- Whatever gets deleted (item, button, page, folder, profile, plugin, import) is first written to `lixeira-plugins.jsonl` in the data folder (one JSON line per item; it contains the settings, secrets included, and only the file owner can read it). Recovery is manual. If the trash file cannot be written, the previous config is copied to `config.json.sem-lixeira-<date>` before saving.
- The first run of this version keeps a one-time copy, `config.json.antes-carrossel` (per device and profile in use).

## Backup and older versions
A backup with a carousel is exported as **version 2**, which older app versions reject (instead of importing and losing items). Going back to an older version does not remove the carousel from `config.json`: it shows item 1 only. Note: the "without secrets" export of an older version does **not** filter the settings of the extra items; export from the new version.
