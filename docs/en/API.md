# Local API, command line and MCP

To automate the deck from scripts or from an assistant with MCP support. Everything runs **on your own computer** and needs the app open. The configuration page and the local routes without a token only serve the operating-system account that runs the app; another account needs the key in the `owner-key` file ([SECURITY.md](../../SECURITY.md)). The `/api/v1` API below uses only its own token.

## Token
On start the app creates the `api-key` file in the data folder, readable only by your user. The CLI and the MCP server read it by themselves (installed app, or the repository `data/`). Use `DECK_DATA` for another folder; `DECK_TOKEN` passes the token directly and `DECK_PORT` changes the port (8765). To rotate the token, delete the file and restart the app.

> The CLI and the MCP server send the token to whatever is listening on the port (`127.0.0.1:8765`), without checking who it is. Use them with the app open; see [SECURITY.md](../../SECURITY.md#local-api-cli-and-mcp).

## What you can do
Query devices and pages, show a page, press an already configured button, and turn the screen on/off or change its brightness.

What you **cannot** do: create or edit buttons, press buttons that run commands (or open programs and scripts), turn the command permission on, install plugins or read secrets. While the computer is locked, presses are refused when that option is on.

## Command line
Needs Node 22.18 or newer and a clone of the repository (no dependencies).

```bash
node node/src/cli.ts status
node node/src/cli.ts pages --device n4
node node/src/cli.ts page Principal
node node/src/cli.ts press 0 --page Principal        # --hold = hold
node node/src/cli.ts display off                     # on, off, toggle, up, down
node node/src/cli.ts display set 40
```
`slot` is the button position on the page, as reported by `pages`. `--device` accepts `esp` (default), `n4` and `d200`; on the last two `display` only accepts `set`.

## MCP
A stdio server with the tools `deck_status`, `deck_pages`, `deck_switch_page`, `deck_press` and `deck_display`. In Claude Code:

```bash
claude mcp add stream-deck -- node /path/to/repository/node/src/mcp.ts
```

## HTTP
`http://127.0.0.1:8765/api/v1/...` with `Authorization: Bearer <token>`. Requests from a browser (with `Origin`) are refused.

| Route | Body |
|---|---|
| `GET status` | |
| `GET pages?device=` | |
| `POST page` | `{"device":"esp","page":"Principal"}` (name or number) |
| `POST press` | `{"page":1,"slot":0,"hold":false}` (no `page` = current one) |
| `POST display` | `{"op":"set","value":40}` |

Errors: `401` missing or wrong token · `403` request from elsewhere, from a browser, or a button that runs a command · `404` unknown device, page or button · `423` computer locked. ESP brightness goes from 10 to 100, in steps of 10.
