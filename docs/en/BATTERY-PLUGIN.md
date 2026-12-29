# "Board Battery" plugin

*[Português](../PLUGIN-BATERIA.md)*

An example plugin shipped in the repository, in [`plugins-proprios/bateria-esp.deckplugin`](../../plugins-proprios/bateria-esp.deckplugin). It shows the ESP board's battery and controls its screen.

## Actions
| Action | What it does |
|---|---|
| Battery level | shows the percentage and voltage (green above 30%, yellow from 15 to 30%, red below 15%); refreshes every 5 s, and a tap refreshes right away |
| Brightness + / Brightness - | raises or lowers the board screen brightness |
| Blank screen | turns the screen off; any touch on the board turns it back on |
| Power off board | powers the board off (deep sleep); press its **RESET** button to turn it back on |

## What it needs
- A **connected ESP** board. The battery reading is GPIO9 of the reference board (ES3C28P); with no board or no reading, the button shows "no reading".
- The buttons always act on the ESP board, even when placed on the MiraBox N4 Pro or the Ulanzi D200, which have their own brightness and sleep.
- Nothing to configure: no key, account or password. It only talks to the app, on this computer.

## Installing
It is **not preinstalled** with the app. Download the repository source (Code → Download ZIP), extract it and, on the **Plugins** screen, under **Import from another folder or .zip file**, give the `plugins-proprios/bateria-esp.deckplugin` folder. The actions show up in the library; drag one to a button.

Plugins run code with your user's permissions. To write your own, see [Create a plugin](CREATE-PLUGIN.md).
