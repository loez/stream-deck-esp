# Installing Stream Deck ESP (without Apple signing)

*[Português](../INSTALAR.md)*

Packages come from the GitHub **Releases** page (one per system; macOS has Apple Silicon and Intel builds).

## macOS
The app is neither signed nor notarized by Apple (that needs the paid developer account). macOS flags downloads as "quarantined" and,
without notarization, shows "app is damaged" or "unidentified developer". Three ways to clear it, once:

0. **`.dmg` installer (recommended):** open the `.dmg`, drag the app to Applications and double-click *"Liberar app (rodar depois de arrastar).command"* ("Release app (run after dragging)"); it removes the quarantine flag. If macOS refuses the `.command`, use option 1.
1. **Terminal:**
   ```
   unzip Stream-Deck-ESP-*-mac-*.zip -d /Applications
   xattr -dr com.apple.quarantine "/Applications/Stream Deck ESP.app"
   open "/Applications/Stream Deck ESP.app"
   ```
2. **Through the UI:** open the app (it will fail), then System Settings > Privacy & Security > "Open Anyway".

If you build on your own Mac (`cd app && npm run dist`) none of this applies: what you build has no quarantine flag.
The first time a button sends a shortcut/text, grant the app **Accessibility** and **Automation** permissions.

## Windows
Extract the zip and open `Stream Deck ESP.exe`. SmartScreen may warn (unsigned app): "More info" > "Run anyway".
The firewall asks once about private networks: allow it (the board needs it).

## Linux
`tar xzf Stream-Deck-ESP-*-linux-*.tar.gz` and run `Stream Deck ESP`. Dependencies: see [PLATFORMS.md](PLATFORMS.md).
To start automatically at login (hidden in the tray via `--hidden`), enable **Open at system startup** in the tray menu — this writes `~/.config/autostart/stream-deck-esp.desktop` and updates the path automatically if you move the app folder.

## Updates
The app tells you when a new version is out and updates **with one click** (tray menu or the notice on the page). Nothing is installed without your click.

- **Where it comes from:** the project's latest public GitHub Release. The app checks at startup and every 6 hours; with no internet it stays quiet. The request carries no key, account or identifier of yours (GitHub sees your IP address, as with any visit).
- **Turning it off:** untick **Check for updates automatically** in the tray menu or in Settings > Board and screen. **Check for updates** still works when you ask.
- **What is verified:** only the package from this repository, over HTTPS, matching the SHA-256 GitHub publishes for the file (without it the app will not install). On macOS the signature of the downloaded app is verified too.
- **How it switches:** the package is prepared in a temporary folder next to the app; the app closes, the current version is kept aside, the new one is moved into place and the app opens again. If anything fails, the previous version is put back. Buttons, profiles and settings live in the data folder and are not touched.
- **When it only notifies** (and opens the release page): no write permission to the app folder, running from source, a folder holding files that are not the app's (on Windows and Linux, keep the app in its own folder), app opened straight from the `.dmg`, or Linux with `chrome-sandbox` set up as root.
- **macOS:** the packages carry no Apple developer signature, so the system may ask for permissions (Accessibility, Automation) again after updating.

One-click update exists from **1.12.0** on: if you are on 1.11.1 or older, **download this version by hand** once from the Releases page and replace the app (buttons and settings stay in the data folder). On macOS the system may then ask for the permissions again.

Checked by the author on 31 December 2026, on macOS and Windows, against a test release server. Updating from a real GitHub Release (1.11.1 to 1.12.0) was checked on macOS. **Not tested yet:** with a real Release on Windows, and on a Linux desktop.

## Other accounts on the same computer
The configuration page only opens for the operating-system account that runs the app. From another account the browser shows a field for the key: the contents of the `owner-key` file in the data folder (tray menu > **Show the data folder**, on the owner account). Details and limits: [SECURITY.md](../../SECURITY.md#local-accounts).

## Another program on the same port
The app uses port **8765**. If another program uses it too, `localhost:8765` in a browser may open that program instead of the app (you see, for instance, "Upgrade Required"). The app warns you and keeps an item in the tray menu. Use `http://127.0.0.1:8765` or change the other program's port. Common case: the **OBS** WebSocket server (Tools > WebSocket Server Settings), whose default port is 4455, or an OBS plugin from another vendor (the MiraBox and Ulanzi ones, installed by their software); our OBS plugin does not need them. If the other program starts first, the app cannot start: it says so and offers **Try again** once the port is free.

## MiraBox N4 Pro
Support ships in the Releases packages from v1.4.0 on: install as above, **quit the official software (Stream Dock)** and plug the N4 in; it shows up on the configuration page by itself. No firmware flashing or pairing is needed. Details: [N4PRO.md](N4PRO.md).

## Ulanzi D200 / D200H
Support ships in the Releases packages from v1.6.0 on (experimental; D200H tested on macOS and D200 tested by a contributor on Linux — Manjaro / KDE Plasma Wayland): install as above, **quit Ulanzi Studio** (and disable its autostart) and plug the device in; it appears on the configuration page, where you pick it at the top. No firmware flashing, pairing or Ulanzi Studio needed. Details: [D200.md](D200.md).

## Linux: USB permission for the N4 Pro and the D200
By default Linux only lets the administrator (root) open this kind of USB device directly. The udev rule grants that one device to the logged-in user. Without it the app sees the device but cannot open it. It is a one-time step; then unplug and replug the cable. macOS and Windows do not need it. Run only the block for your device.

```bash
curl -LO https://raw.githubusercontent.com/loez/stream-deck-esp/main/tools/99-mirabox.rules
sudo cp 99-mirabox.rules /etc/udev/rules.d/
sudo udevadm control --reload-rules && sudo udevadm trigger
```

```bash
curl -LO https://raw.githubusercontent.com/loez/stream-deck-esp/main/tools/70-ulanzi-d200.rules
sudo cp 70-ulanzi-d200.rules /etc/udev/rules.d/
sudo udevadm control --reload-rules && sudo udevadm trigger
```

To build from source:
```bash
git clone https://github.com/loez/stream-deck-esp && cd stream-deck-esp
(cd node && npm ci) && cd app && npm ci && npm run dist
```
The app ends up in `app/dist/`.

## Building the packages
- **Publish:** push to `main`. The `release` workflow runs `ci`, picks the version from the commits since the last tag (`fix:` = patch, `feat:` = minor, `!` or `BREAKING CHANGE` = major), creates the tag and the Release with the Windows and Linux packages, then attaches the firmware and the Intel Mac package. Do not tag by hand. The Apple Silicon package is built on a Mac with `tools/mac-local.sh vX.Y.Z`. If `ci` fails, nothing is published.
  To test without publishing: Actions > release > Run workflow (packages are kept as artifacts for 14 days).
- **Only on your Mac:** `cd app && npm run release` (produces `dist/Stream-Deck-ESP-<version>-mac-arm64.zip`).

## Device switcher
From v1.9.0 on. The top of the configuration page only lists devices that are **connected** and those you have **built something on** (buttons, pages or profiles; these show an unlit indicator while disconnected). The empty home page, the N4's factory knobs and the "Home" key the fixed bar adds by itself do not count. With a single device the switcher is hidden. The ESP board shows up once it talks to the computer (or while pairing is open); to pair one while on another device, open the connection indicator at the top and click **Pair ESP board**.
