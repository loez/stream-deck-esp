# Security / Segurança

## Reporting a vulnerability
Please **do not open a public issue** for security problems. Use GitHub's private vulnerability reporting (Security tab → "Report a vulnerability") on this repository. / Não abra issue pública para falhas de segurança: use o relato privado de vulnerabilidade do GitHub (aba Security).

## Threat model (short)
- The server binds to all interfaces (the board must reach it) but **only localhost** can use the configuration API; board endpoints require the pairing token (`X-Deck`). Requests that install code (plugins) or replace the whole configuration (backup import) additionally require `Content-Type: application/json`/zip, which a cross-site web page cannot send without a CORS preflight (the server refuses it).
- Pairing: during a 90 s window the board receives the token once. Use it on a trusted network. "Revogar acesso" generates a new token.
- **MiraBox N4 Pro** (USB): the server sends only an allow-list of volatile commands; it never writes the boot logo or firmware. It does not open the device while the official software is running.
- **Plugins execute code** with your user's permissions. Install only trusted plugins; installing from a GitHub URL or `.zip` downloads and runs third-party code.
- **Standalone mode** stores webhook / Home Assistant / MQTT secrets on the board's flash in clear text. Never commit or share flash dumps (`*.bin`), and erase them from the board (serial command `X`) before giving it away.
- Backups exported from the app leave tokens and passwords out unless you tick the option to include them: the Home Assistant token, the MQTT password, plugin settings and webhook headers whose names look like secrets, and user/password or secret query parameters in URLs. Webhook addresses (path included) and bodies, typed text and commands are **not** filtered; treat backup files as secrets anyway.
- The safety copies made before a backup import (`backups/` in the data folder) include secrets; only the 5 most recent are kept.
- **USB cable:** the server only repeats the board's own requests received over the cable; the rest of the API is not reachable from it.
- **Locked screen:** with the desktop app on macOS or Windows, taps on ESP boards are ignored while the computer is locked (can be turned off under Settings). Linux does not report locking.
- **Pairing is not authenticated:** during the 90 s window the first device that identifies itself as a board gets the token. The page shows which address received it; if it is not your board, revoke access.
- **Update check:** the app asks GitHub for the project's latest public release (at startup and every 6 hours; can be turned off). No key or user identifier is sent; GitHub sees your IP address. Nothing is installed without a click; only HTTPS assets of this repository whose SHA-256 matches the digest published by the GitHub API are accepted (plus `codesign --verify` on macOS). This protects against corrupted or swapped downloads, not against a compromise of the GitHub repository or account: the packages are not signed with a developer certificate.
- Do not expose port 8765 to the internet.
