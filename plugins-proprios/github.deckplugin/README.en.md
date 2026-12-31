# GitHub

*[Português](README.md)*

Keys showing what is waiting for you on GitHub and the status of your workflows. **Read-only:** the plugin only queries. Unofficial project, not affiliated with GitHub.

| Button | What it shows | Tap |
|---|---|---|
| Review requests | open PRs waiting for your review (including requests to your teams) | opens the list in the browser |
| My PRs | your open PRs | opens the list |
| Notifications | unread notifications (`50+` when there are more) | opens the inbox |
| Workflow | the latest run: passed, failed, running, queued or stopped | opens that run |
| Next item | browses one of the four lists | (advances) |

## Browsing a list
- **With a knob (MiraBox N4 Pro):** put one of the first four buttons on a knob. **Turn** to browse; **press** to open the item shown.
- **Without a knob (Ulanzi D200H, 3.5" and 7" ESP32, or the N4 keys):** use the **Next item** key with the same list (for workflows, the same repository, file and branch). Each tap advances; **tapping the list key opens the selected item**. Keep both on the same page.

After 15 idle seconds, or after opening an item, the button goes back to the number. Lists hold up to 30 PRs, 50 notifications or 10 runs. Only `https://github.com/` addresses are opened. Opening a notification here does not mark it as read.

## Install
In the app: **Settings > Third-party Plugins > Install from GitHub** and paste:

```
https://github.com/loez/stream-deck-esp/tree/main/plugins-proprios/github.deckplugin
```

## Login
**Easiest:** have [GitHub CLI](https://cli.github.com) logged in on this computer (`gh auth login`). The plugin asks `gh` for the token and keeps it in memory only. `gh` is looked for in the usual places of each system, even when the app is opened from Finder or a menu. Note that the `gh` login usually has write permissions; the plugin only reads.

**Your own token (optional):** paste a personal access token in the button settings. It is stored in `config.json` in the plugin folder (on macOS and Linux readable by your user only; on Windows protected by your user folder permissions), never goes to the log, is not sent back to the settings page and is not part of backups. A saved token is used instead of `gh`.

| Token type | PRs and workflows | Notifications |
|---|---|---|
| **Fine-grained, read-only** (Pull requests: read, Actions: read) | yes, on the repositories granted to it | **no** (GitHub does not accept this type for notifications) |
| **Classic** with `notifications` | public repositories only | yes |
| **Classic** with `repo` | yes, private ones too | yes; this scope also grants **write** access |

## GitHub limits
Each list is queried once a minute (a running workflow every 30 seconds), only while one of its buttons is on a visible page. Requests go one at a time, with ETags for notifications and workflows ("nothing changed" does not use your quota; PR search offers no ETag and uses 2 of the 30 searches per minute), honouring `X-Poll-Interval`, `Retry-After` and the end of the quota.

## What the key says
The labels follow the app language: NO LOGIN (no saved token and no logged-in `gh`), TOKEN? (GitHub refused the token), NO ACCESS (the token lacks permission, e.g. fine-grained on notifications), REPO? (repository missing, or it/the workflow does not exist for this login), LIMIT (API limit; the plugin waits and resumes), OFFLINE / ERROR (no connection or GitHub error; the last number, if any, stays on the key in grey).

## Tested
Checked by the author on 31 December 2026, on macOS, on the MiraBox N4 Pro. There are also automated tests with a fake API and a fake `gh` (`node test/plugin-github.ts`, inside `node`). **Not tested yet:** D200H, ESP32, Windows and Linux.

## References
GitHub REST API: [search](https://docs.github.com/en/rest/search/search), [notifications](https://docs.github.com/en/rest/activity/notifications), [workflow runs](https://docs.github.com/en/rest/actions/workflow-runs), [best practices](https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api).
