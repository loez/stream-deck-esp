# JMGO Projector plugin (Android TV)

[Português](../PLUGIN-PROJETOR-JMGO.md) · Source: [`plugins-proprios/projetor-jmgo.deckplugin`](../../plugins-proprios/projetor-jmgo.deckplugin)

Power, volume and mute for a JMGO Android TV projector over the local network, with no account or cloud. **Unofficial** project, not related to JMGO or Google.

> **Test status:** checked by the author on 30 December 2026, on a real JMGO projector, on macOS: pairing and control. There are also automated tests against a fake device. Windows, Linux and other Android TV / Google TV devices (same protocol) **were not tested**.

## Protocol and terms

It uses "Android TV Remote" v2 (ports 6466 and 6467), the one behind the Google TV app remote, with an on-screen pairing code. There is **no official public specification** for third-party programs: it is known through community reverse engineering ([androidtvremote2](https://github.com/tronikos/androidtvremote2), [Home Assistant integration](https://www.home-assistant.io/integrations/androidtv_remote)). We found no Google or JMGO terms allowing or forbidding it for this use. A device update may break the plugin.

## Install and pair

1. Projector on and on the **same network** as the computer (guest networks usually isolate devices).
2. In the app: **Settings > Third-party Plugins > Install from GitHub**, with `https://github.com/loez/stream-deck-esp/tree/main/plugins-proprios/projetor-jmgo.deckplugin`.
3. Drag **Projector: power** onto a button and open its settings.
4. Click **Search the network** and choose the projector (or type the IP shown in its network settings).
5. Click **Pair**. The projector shows a 6 character code; type it and confirm.

Pairing applies to every button of the plugin. To undo, use **Forget** (and, if the device lists paired remotes, remove "Stream Deck ESP").

On macOS, allow **Local Network** access if asked (System Settings > Privacy & Security > Local Network). On Windows, allow the app through the firewall for private networks.

## Turning the projector on (Wake-on-LAN)

When off, the projector leaves the network. The plugin sends a **Wake-on-LAN** packet to its MAC address, learned on the first connection (or typed in the settings). The device must have network wake / "wake on Wi-Fi" enabled, where available (**the JMGO menu name was not confirmed**). Waking can take 5 to 45 seconds, and some models do not wake over Wi-Fi or after being unplugged.

Tip: reserve a fixed IP for the projector in your router. If the IP changes, the plugin tries to find it again by its announced name.

## Actions

| Action | Tap | Knob |
|---|---|---|
| Projector: power | turns off, or on (network/Wake-on-LAN) | |
| Projector: volume up / volume down | changes the volume | |
| Projector: mute / volume | mutes | turn to change the volume |

Keys use one image per state (on/off, volume, mute), the same ones as the original extension; before pairing they show the action icon.

## Troubleshooting

| Symptom | Check |
|---|---|
| Nothing found | same network, projector on, Local Network permission / firewall; type the IP |
| "Could not reach the projector" | wrong IP or device off |
| "Wrong code" | click Pair again for a new code |
| Does not power on | the MAC in the button settings and network wake on the projector |
| Button shows OFFLINE | the plugin reconnects by itself |

## Stored data

Address, MAC and the pairing certificate are kept in the app's data folder, in a file only your user can read (0600 on macOS and Linux), unencrypted, outside backups. The log contains no IP or MAC.

## If you used the projector in the old "Smart Life" plugin

This is a **new, separate** plugin: it lives alongside the old one but **inherits nothing** from it. Add the new buttons, pair again (the old certificate is not copied) and only then remove the old buttons. Install and test this one **before** updating the [Smart Home plugin](SMART-HOME-PLUGIN.md): after that update the old projector buttons stop working.
