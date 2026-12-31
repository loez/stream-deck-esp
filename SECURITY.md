# Security / Segurança

## Reporting a vulnerability
Please **do not open a public issue** for security problems. Use GitHub's private vulnerability reporting (Security tab → "Report a vulnerability") on this repository. / Não abra issue pública para falhas de segurança: use o relato privado de vulnerabilidade do GitHub (aba Security).

## Threat model (short)
- The server binds to all interfaces (the board must reach it) but the configuration API accepts **only localhost and only the operating-system account that runs the app** (see *Local accounts* below); board endpoints require the pairing token (`X-Deck`). Requests that install code (plugins) or replace the whole configuration (backup import) additionally require `Content-Type: application/json`/zip, which a cross-site web page cannot send without a CORS preflight (the server refuses it).
- Pairing: during a 90 s window the board receives the token once. Use it on a trusted network. "Revogar acesso" generates a new token.
- **MiraBox N4 Pro** (USB): the server sends only an allow-list of volatile commands; it never writes the boot logo or firmware. It does not open the device while the official software is running.
- **Plugins execute code** with your user's permissions. Install only trusted plugins; installing from a GitHub URL or `.zip` downloads and runs third-party code.
- **What some of our plugins can touch:** the Claude Code Panel edits `~/.claude/settings.json` only when you click Install or Remove hooks (keeping a copy), and its hooks only record the session state; GitHub only reads, with your `gh` login or a token you paste, kept in `config.json` in the plugin folder (the `gh` login usually has write access); Docker and ports runs only `start`, `stop` and `unpause` on the container or project chosen on the key; Soundboard plays files you point it to. / Painel do Claude Code só altera o `settings.json` quando você clica; o GitHub só lê (o login do `gh` costuma ter escrita); o Docker só inicia, para ou despausa o que foi escolhido na tecla.
- **Standalone mode** stores webhook / Home Assistant / MQTT secrets on the board's flash in clear text. Never commit or share flash dumps (`*.bin`), and erase them from the board (serial command `X`) before giving it away.
- Backups exported from the app leave tokens and passwords out unless you tick the option to include them: the Home Assistant token, the MQTT password, plugin settings and webhook headers whose names look like secrets, and user/password or secret query parameters in URLs. Webhook addresses (path included) and bodies, typed text and commands are **not** filtered; treat backup files as secrets anyway.
- The safety copies made before a backup import (`backups/` in the data folder) include secrets; only the 5 most recent are kept.
- **USB cable:** the server only repeats the board's own requests received over the cable; the rest of the API is not reachable from it.
- **Locked screen:** with the desktop app, taps on ESP boards are ignored while the computer is locked (can be turned off under Settings). On Linux this depends on the desktop reporting the lock over D-Bus; with the server alone (`npm start`) locking is not detected.
- **Pairing is not authenticated:** during the 90 s window the first device that identifies itself as a board gets the token. The page shows which address received it; if it is not your board, revoke access.
- **Update check:** the app asks GitHub for the project's latest public release (at startup and every 6 hours; can be turned off). No key or user identifier is sent; GitHub sees your IP address. Nothing is installed without a click; only HTTPS assets of this repository whose SHA-256 matches the digest published by the GitHub API are accepted (plus `codesign --verify` on macOS). This protects against corrupted or swapped downloads, not against a compromise of the GitHub repository or account: the packages are not signed with a developer certificate.
- **Plugin events:** a plugin receives computer events (lock, sleep, focused app, apps opened or closed) only if it declares them; for apps it gets the identifier and name, never window titles. A plugin still runs with your permissions.
- Do not expose port 8765 to the internet.

## Local accounts
The loopback address is shared by every account on a computer, so the server asks the operating system who owns each local connection (Linux: `/proc/net/tcp`; macOS: `lsof`; Windows: the TCP table and the process token, through a PowerShell helper). The configuration page and API, the plugin WebSocket and pairing requests coming from this computer are accepted only for the account running the server. Anyone else needs the key in `owner-key` (data folder, readable only by the owner), sent as the `X-Deck-Owner` header or typed once in the browser. The desktop app window sends it by itself. On Linux and macOS the data folder is also set to mode 0700.

**If identification does not work on a computer** (a startup self-test fails: for example PowerShell blocked by policy), local access stays open to any account, as in earlier versions, so the owner is never locked out. The log shows `[acesso] AVISO` and `GET /api/status` includes `openToLocalUsers: true`. The same happens when the server runs as root without `sudo` (there is no way to know who the owner is).

**Not covered:** programs running as your own account; anything that reaches the server *as* your account (port forwarding or SSH tunnels you open, proxies, containers or virtual machines whose traffic is relayed by a process of yours); administrators and root; other servers that plugins open; another account starting its own program on port 8765 before the app does. Board routes and `/api/notify` and `/api/v1` keep their own tokens.

The page does not show that access is open; check the log or `GET /api/status`. To replace the owner key, delete `owner-key` and restart the app (browsers that typed the old one must type the new one).

## Local API, CLI and MCP
`/api/v1` listens on the same port, only for requests from this computer without an `Origin`, and requires the token in `api-key` (data folder, readable only by the owner). It can list pages, switch page, press configured buttons (never ones that run commands) and adjust the screen.

**The CLI and the MCP server send that token to whatever is listening on `127.0.0.1:<port>`**; they do not verify that it is Stream Deck ESP. If the app is closed or has stopped and another account or program on the computer takes the port, running the CLI or the MCP server hands it the token. On a shared computer, run them only with your app open, and if in doubt delete `api-key` and restart the app. The desktop app window sends the owner key only after its own server has started on the port.

**Contas do computador (resumo em português):** a página, a API local, o WebSocket dos plugins e o pareamento pedido do próprio computador só valem para a conta que roda o servidor; outras precisam da chave do arquivo `owner-key`. Se o sistema não permitir identificar a conta, o acesso local fica como antes (com aviso no log). Não protege contra programas da sua própria conta, túneis ou encaminhamentos que chegam como ela, nem administradores.

**CLI e MCP:** enviam o token de `api-key` a quem estiver atendendo na porta, sem conferir quem é. Se o app estiver fechado e outra conta ou outro programa ocupar a porta, recebe o token. Em computador compartilhado, use-os só com o seu app aberto; na dúvida, apague `api-key` e reinicie o app.
