# Power Station (EcoFlow compatible, unofficial)

*[Português](README.md)*

Shows battery, watts and remaining time of power stations and operates their outputs through the cloud, over HTTPS and MQTT with TLS only, with no dependencies. Independent plugin: **not an EcoFlow product** and not endorsed by EcoFlow.

## What it does
Battery %, input and output watts, remaining time, AC, USB, 12 V, X-Boost, device power (smart plug, WAVE, GLACIER ECO mode), charge limit, discharge limit and AC charging power. Several stations: each button picks its own. On the N4 Pro the three settings work with a knob: turn to choose, press to apply (turning sends nothing).

## Safety
- **Turning off needs a second tap within 3 s**, showing the watts. Turning on works on the first tap.
- Raising the discharge limit to the current charge (or above) also needs the second tap.
- Without a state reading, or with the device offline, **nothing is sent**. No command is ever resent; after sending, the plugin reads the state back and warns if it is not confirmed.
- **Sequences, carousel and multi-actions also operate the device** (the app does not tell the plugin where the tap came from).
- Polling only happens with a visible button (10 s minimum, backing off on errors).
- Do not rely on this plugin for anything critical (medical equipment, for instance).

## Pick a mode
| | Developer keys (official) | E-mail and password (unofficial) |
|---|---|---|
| API | EcoFlow public API | the app's API |
| Requires | approval at developer.ecoflow.com | your app account |
| Risks | personal use terms | may stop at any time, **the account may be blocked** and it may go against the terms |
| Devices | discovered automatically | you type the serial number and pick the model |

### Step by step: official keys
1. Sign in at <https://developer.ecoflow.com> and apply for developer access (approval can take days). Read the agreement: the intended use is **personal**.
2. Once approved, open *Security* and create the **AccessKey / SecretKey** pair.
3. On the Stream Deck, put one of the plugin actions on a button, choose "Developer keys", paste both and click **Connect**. The plugin tries the three regional servers and keeps the one that accepts the keys.

"Keys refused": wrong key or another region. "Device not served": the official API does not cover that model.

### Step by step: e-mail and password (unofficial)
1. In the button settings choose "App e-mail and password", fill them in and tick that you have read the risks.
2. After connecting, open **Devices**, type the **serial number** (in the app, under device information), a name and the **model**.
3. To leave, **Disconnect and delete data**.

**Official mode keys** (AccessKey and SecretKey) are stored in clear text in `config.json` (0600): whoever can read your files can use them.

**The password** is stored encrypted (AES-256-GCM, random IV) in `config.json` (0600) and decrypted only to log in again when the server refuses the credentials (at most once every 10 minutes). The random key lives in the system keyring: macOS Keychain (`security`), Secret Service on Linux (`secret-tool`) or DPAPI on Windows. **Without a keyring the key goes to `cofre.pem` (0600) in the same folder: weak protection.** In every case this protects against casual reading and file copying, **not** against programs running as your user.

Use **Disconnect** before deleting the plugin, so the key also leaves the system keyring.

## Models
**Tested on real hardware (2027-01-01, macOS and MiraBox N4 Pro):** battery, output watts and AC output on a DELTA E980 (DELTA 2 profile). Other commands and models were tested in a simulator only (fake server and broker).

| Model | Official keys | E-mail and password |
|---|---|---|
| DELTA 2 (and DELTA E980, used as Delta 2) | AC, X-Boost, USB, 12 V, limits, AC charge | same |
| DELTA 2 Max | AC, X-Boost, USB, 12 V, limits, AC charge | AC, USB, 12 V, limits, AC charge |
| DELTA 3 1500 | read only | AC, X-Boost, USB, 12 V, limits, AC charge |
| River 2 / River 2 Max | read only | AC, X-Boost, 12 V, discharge, AC charge (2 Max: also charge limit) |
| River 2 Pro | AC, X-Boost, 12 V, limits | same, plus AC charge |
| DELTA Pro | AC, X-Boost, 12 V, limits, AC charge | same |
| DELTA Max | AC, USB, 12 V, limits | AC, X-Boost, USB, 12 V, limits, AC charge |
| DELTA Mini | read only | AC, X-Boost, 12 V, charge limit, AC charge |
| River Pro / River Max | read only | AC, X-Boost, 12 V, charge limit |
| River Mini | read only | AC, X-Boost, charge limit |
| DELTA Pro 3 | high/low AC, X-Boost, 12 V, limits, AC charge | not supported (binary protocol) |
| DELTA 3 Max / Max Plus | AC (and AC 2 on Plus), 12 V, X-Boost, limits | not supported |
| DELTA Pro Ultra | AC, X-Boost, limits, AC charge (no DC output) | not supported |
| PowerStream | readings and limits | not supported |
| Smart Plug | on/off, watts | not supported |
| STREAM / STREAM 5000 | AC outputs | not supported |
| WAVE 2 | on/off | same |
| GLACIER | readings and ECO mode | same |
| Smart Home Panel 2 | battery, charge limit, charging power | not supported |
| Smart Home Panel, Power Kits, PowerOcean | read only | not supported |
| Others | read only, whatever comes | read only, whatever comes |

The model is detected from the name reported by the API or from the start of the serial number; if it is wrong, pick it on the settings page.

### DELTA E980
According to retailers the E980 is the *DELTA 2 Black*: 980 Wh LiFePO4, 500 W AC. **Not confirmed** by an official document: the serial prefix, whether the official API serves it, its USB/12 V outputs and the AC charging range. If it is not detected, pick "DELTA 2 / E980". The Home Assistant integration recognising it as a Delta 2 is why that profile is used.
