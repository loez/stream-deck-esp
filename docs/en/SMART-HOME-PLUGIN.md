# Smart Home plugin (Tuya / Smart Life)

[Português](../PLUGIN-CASA-INTELIGENTE.md) · Source: [`plugins-proprios/casa-inteligente-tuya.deckplugin`](../../plugins-proprios/casa-inteligente-tuya.deckplugin)

Controls the air conditioners, plugs and infrared (IR) TV/set-top boxes that are already in your **Smart Life** or **Tuya Smart** app, through **your own Tuya Cloud project** and, optionally, over the [local network](#local-control-network). It is a **compatible, unofficial** project: Tuya does not make, review or endorse it.

> **Testing status:** tested with Wi-Fi air conditioner and Wi-Fi plug over the local network, with a real account and devices (macOS and MiraBox N4 Pro, 2027-01-01). Infrared, Windows and Linux: not tested. The rest only in automated tests with a **fake** cloud and device. The steps below were checked against the documentation available on 2026-12-30; Tuya console menu names may have changed.

## Before you start: terms and limits

- You create **your own** Tuya project and use **your own** keys. The plugin ships none.
- The free plan (**Trial Edition**) is, in the price list's words, only for individual developers or debugging: **commercial use is prohibited**. In a company, buy a paid plan.
- Trial quotas in [Pricing, version 20260728](https://images.tuyacn.com/goat/pdf/01KYM552DM60A2RF4324QS7633/Pricing_Tuya%20Developer%20Platform_Tuya%20Developer%20Platform.pdf): about **26 thousand API calls** and 68 thousand messages per month, 1 data center, up to 50 devices (10 controllable). Over quota, the service stops until the next month.
- In the [developer agreement](https://security.console.tuya.com/auth/policies/service) we found no clause specifically about this kind of personal use or about your own programs using the keys; it asks you to keep the account confidential. This is not legal advice: read the terms.

**What the plugin spends:** each tap is 1 call (sometimes 2). Background refresh only reads devices with a button on the page being shown: every 10 minutes (default) is about 4,300 calls a month **per device**; every minute is about 43,000, which already exceeds the Trial. Change it in the button settings.

## 1. Put your devices in the phone app

Install **Smart Life** or **Tuya Smart**, create the account and add your devices. For IR TV and IR air conditioners you need a Tuya compatible IR blaster and its "remote control" created in the app; test it in the app first.

Note the **account region**: in the app, **Me > Settings > Account and Security > Region** (names may vary).

## 2. Create the Tuya Cloud project

1. Create an account at <https://iot.tuya.com> (the developer account; it can differ from the app account).
2. **Cloud > Project Management > Create Cloud Project**.
3. Fill in name and description; for *Development Method* choose **Smart Home**.
4. For **Data Center**, pick the one for your app account region (below).
5. In the **Authorize API Services** window, keep the preselected APIs and click **Authorize**.

References: [Platform configuration (Tuya's GitHub)](https://raw.githubusercontent.com/tuya/tuya-home-assistant/main/docs/platform_configuration.md) and [Quick start](https://developer.tuya.com/en/docs/iot/quick-start1?id=K95ztz9u9t89n) (archived).

### Which data center?

The official table is in [App accounts and data centers](https://developer.tuya.com/en/docs/iot/oem-app-data-center-distributed?id=Kafi0ku9l07qb). **Brazil:** it now lists **Eastern America**, but that change (2025-11-25) applies to new registrations; older accounts stay where they were, usually **Western America**. We could not confirm the rule for Smart Life/Tuya Smart accounts. If the device list comes back empty, enable the other data center in the project and select it in the plugin.

| In the plugin | API address |
|---|---|
| Western America | `openapi.tuyaus.com` |
| Eastern America | `openapi-ueaz.tuyaus.com` |
| Central Europe | `openapi.tuyaeu.com` |
| Western Europe | `openapi-weaz.tuyaeu.com` |
| India | `openapi.tuyain.com` |
| Singapore | `openapi-sg.iotbing.com` |
| China | `openapi.tuyacn.com` |

([official list](https://developer.tuya.com/en/docs/iot/api-request?id=Ka4a8uuo1j4t4))

## 3. Link the app account to the project (QR)

1. In the project: **Devices > Link Tuya App Account** (or **Link App Account**) **> Add App Account**. A QR code appears.
2. On the phone, open Smart Life/Tuya Smart and use the app's own QR scanner (usually an icon at the top of the home or **Me** screen).
3. Confirm on the phone. Your devices show up in the **Devices** tab.

## 4. Check the APIs

Under the project's **Service API** (or **Cloud > Cloud Services**, **Go to Authorize**), keep authorized:

- **IoT Core**
- **Authorization Token Management**
- **Smart Home Basic Service**, if your account shows it
- for IR TV/AC: **IR Control Hub Open Service**

Names vary between accounts and over time. **Unconfirmed:** whether the IR service is really required by this plugin (it only uses the ordinary device commands); enable it if IR buttons answer with a permission error.

## 5. Get the Client ID and Client Secret

Project **Overview** tab, **Authorization Key**: **Access ID/Client ID** and **Access Secret/Client Secret**. Treat the Secret as a password: never post it in screenshots, issues or chats.

## 6. Install and set up the plugin

1. In the app: **Settings > Third-party Plugins > Install from GitHub**, with `https://github.com/loez/stream-deck-esp/tree/main/plugins-proprios/casa-inteligente-tuya.deckplugin`.
2. Drag an action onto a button and open its settings.
3. Pick the data center, paste the Client ID and Secret and click **Save and list devices**.
4. Choose the device for each button.

The keys are stored in the app's data folder, in a file only your user can read (mode 0600 on macOS and Linux; on Windows the user folder protection applies), **unencrypted**. They are not part of the app backup, are never sent back to the settings screen and are not written to the log.

### Value scale

Some devices report temperature or power multiplied (for example, 240 for 24 °C). The plugin reads the specification of each Wi-Fi AC and plug (one call per device, then stored) and applies the same scale through the cloud and the local network; the knob stops at the device's limits. If the specification cannot be read, values are used as the cloud sends them.

### Air conditioner and IR codes

You normally do not need them: the plugin lists your devices, detects the category and uses the standard codes.

| Device (Tuya category) | Codes used |
|---|---|
| Wi-Fi AC (`kt`) | `switch`, `temp_set`, `mode`, `fan_speed_enum` or `fan`, `swing` / `gear_vertical` / `switch_horizontal`, `display` |
| IR AC (`infrared_ac`) | `switch`, `temp`, `mode`, `fan` (16 to 30 °C, no swing) |
| Plug/switch (`cz`, `pc`, `kg`, `tdq`) | `switch_1` or `switch`, `countdown_1`, `cur_power` |
| IR TV/set-top box (`infrared_tv`, `infrared_stb`) | `switch`, `volume`, `channel`, `direction`, `option` |

To see what **your** device accepts: in the console, **Cloud > API Explorer** (or "Debug Device" in the project's **Devices** tab), query (console path unconfirmed) `GET /v1.0/devices/{device_id}/functions`. If a device is missing from the plugin's list, type its ID (from the **Devices** tab) in the manual field.

Infrared is one way: the TV reports no state, and the Power button toggles.

## Actions

AC: on/off, temperature +1 and -1, temperature knob, preset, current setting, mode, fan speed, swing. Plug: on/off, timer. TV (IR): power, volume, channel, remote key.

Keys use one image per state (on/off, mode, fan speed, temperature from 16 to 30 °C), the same ones as the original extension; when not set up, with no device or on an error, they show the action icon.

"Current setting" shows the temperature **set** on the unit, not the room temperature.

## Local control (network)

Since version 2.3.0, Wi-Fi air conditioners (`kt`) and Wi-Fi plugs/switches (`cz`, `pc`, `kg`, `tdq`) can be controlled directly over your home network. **Off by default.** Tested on a real Wi-Fi air conditioner and plug; other types only against a fake device, written from the behaviour documented in [tinytuya](https://github.com/jasonacox/tinytuya). If you already used the plugin there is nothing to set up again: buttons, settings and keys keep working.

**Turning it on:** in the settings of an AC or plug button, under **Local control (network)**, choose **On**. The Tuya Cloud account is still required: the device list, each *local key* and the command map come from it.

**How it decides:** it uses the local network when the device has a key, an IP and every code of the command is mapped; otherwise it uses the cloud. If the local network fails, the same command goes through the cloud (values are absolute, so repeating never toggles back) and for one minute that device goes straight to the cloud. The screen shows **local** only after the local connection has actually worked; until then, **cloud (reason)**.

**Ordering and confirmation:** commands for one device are sent one at a time, in the order requested; if the local network fails, the ones waiting in the queue go straight through the cloud. Up to version 3.3 a device's acknowledgement may be empty (and anyone on the network could imitate it), so the plugin checks the result with an encrypted read; without that, it repeats the command through the cloud. On 3.1, whose reads are not encrypted, commands tend to go through the cloud as well. Turning local control off, saving a setting or "Search again" cancels whatever was in progress.

**Requirements:**

- Computer and device on the same network (a guest network or the router's "client isolation" prevents it).
- On macOS, allow **Local Network** for the app when asked.
- Discovery uses UDP ports 6666, 6667 and 7000; commands use TCP 6668 on the device. On macOS, AirPlay usually holds port 7000: type the IP by hand if a 3.5 device is not found.
- Many devices accept **one connection at a time**: if the Smart Life app is holding the device over the local network, the plugin uses the cloud. The plugin closes its connection after about 30 idle seconds.

**Manual setup (optional):** IP, protocol version (3.1 to 3.5) and *local key* per device. A fixed IP on the router helps. A typed key counts when the cloud does not return one; if it does, the cloud's replaces it. Pairing a device again changes its key, and the plugin tries to fetch it once more (at most once every 10 minutes).

**Local keys:** whoever has the *local key* and is on your network controls the device. They are stored in the plugin's global settings (the same file as the account keys, outside backups, unencrypted), only while local control is on; turning it off deletes them. The plugin neither sends them to the screen nor writes them to the log. **Caveat:** the app forwards the plugin's global settings to that plugin's own open settings screens; the screen does not use or show these values.

**Left out:** infrared (IR AC, TV and set-top box), always through the cloud; devices behind a hub (Zigbee/Bluetooth); and QR-code login.

## Renewing the plan

When the IoT Core period expires, buttons show **PLAN** (error 28841002). In the console: **Cloud > Cloud Services > IoT Core > View Details** and look for **Extend Trial Period** (or renew/subscribe). The price list FAQ says that after one year you have to pay for renewal; community reports describe an initial 1 month trial, extendable by 1, 3 or 6 months ([tinytuya #736](https://github.com/jasonacox/tinytuya/issues/736), [tuya-home-assistant #804](https://github.com/tuya/tuya-home-assistant/issues/804)). **Not confirmed** in official documentation: check the expiry date in your console.

## Common errors

| On the button or notice | Likely cause |
|---|---|
| `E1004`, signature rejected | wrong Secret, or pasted with spaces |
| `E1013` | computer clock is wrong |
| `E1106`, permission denied | app account not linked, wrong data center, or device of another account |
| `E1114` / `E2007` | the project restricts IPs, or wrong data center for your IP |
| `PLAN` (28841002) | IoT Core plan expired |
| `E2884110` (28841101 / 28841105) | API not subscribed or project not authorized |
| Empty device list | app account not linked (step 3) or wrong data center |
| `NET` | no internet, or a firewall in the way |

[Official error codes](https://developer.tuya.com/en/docs/iot/error-code?id=K989ruxx88swc)

## If you used the old "Smart Life" plugin (made for Ulanzi Studio)

The plugin id and action names were kept, so **installing this one over it updates in place**: AC, plug and TV buttons keep their device.

1. First: **Export backup** in the app and **copy the old plugin folder** (macOS: `~/Library/Application Support/Stream Deck ESP/plugins/`).
2. Install from the address above, or drag a `.zip` of the folder onto the app. It asks for confirmation because the old plugin holds secrets and the new version comes from another origin.
3. On first run the old keys (from `config.json` or saved in buttons) move to the protected settings, and secrets are removed from button settings. The old refresh interval is **not** copied (the new default saves quota).
4. **Do not use "Delete"** on the old plugin: it clears all of its buttons.
5. To roll back: quit the app and restore the copied folder.

Notes: the **JMGO projector** buttons moved to their [own plugin](JMGO-PROJECTOR-PLUGIN.md); the old ones stay on the grid doing nothing until you replace them. No button inherits settings by position. The old `config.json` stays in the folder (with the Secret) so you can roll back; delete it once you no longer need it. App backups made **before** the update may contain the Secret, because the old plugin saved it in the buttons: keep them safe or delete them, and consider generating a new Secret in the Tuya console.
