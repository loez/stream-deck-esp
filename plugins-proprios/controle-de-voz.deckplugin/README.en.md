# Voice Control (Discord)

*[Português](README.md)*

Stream Deck ESP plugin for the Discord app: microphone, deafen, push to talk, voice channels and volumes, over the app's own local IPC.
**Unofficial project, not affiliated with Discord Inc.** Discord is a trademark of Discord Inc. The icons are our own.

> **Tested with the real Discord app** on macOS with the MiraBox N4 Pro (2027-01-01) and in automated tests with a simulated Discord. Camera, screen share, per-participant volume, Windows and Linux: not tested.

## What it does
| Action | What it does |
|---|---|
| Microphone (mute) | toggle, mute or unmute; the icon shows the state |
| Deafen | toggle, on or off; the icon shows the state |
| Push to talk | talks while held; a short tap (ESP board) latches and the next one releases |
| Input mode | voice activity or push to talk |
| Join voice channel | joins the chosen channel; tap again to leave. "Force" only if ticked |
| Leave call | leaves the current channel |
| Voice volume | input (0 to 100) or output (0 to 200), on a key or knob |
| Participant volume | volume or mute of one person in the channel, on a key or knob |
| Camera / Share screen | on or off; shown as unavailable if Discord does not grant the permission |

## Create your application and get the Client ID
1. Go to <https://discord.com/developers/applications> with **the same account** as your Discord app and click **New Application** (the name should **not** contain "Discord"; for example, "My deck"). Accept the developer terms.
2. Under **OAuth2**, add the **Redirect** `http://localhost`, turn **Public Client** on and save.
3. Copy the **Client ID** (Application ID). **Never** copy or use the *Client Secret*.
4. With the Discord desktop app open, drag an action to a button, paste the Client ID in its settings, click **Connect** and approve the request shown **inside Discord**.
5. If you get `invalid_scope`, check that the application belongs to the same account, or add the account under **App Testers** and connect again.

The voice permissions are **officially restricted to Discord partners**. In practice they work for the application owner and up to 50 App Testers, and Discord may change that at any time.

## Terms of use and privacy
- Personal use; software provided as is (MIT), without warranties. By creating the application you accept the Discord developer terms.
- Privacy: Client ID, tokens and your display name and ID are stored only on this computer, in `config.json` in the plugin folder (0600, left out of the app backup). The chosen server, channel or person are kept in the button settings (which are part of the backup).
- The plugin reads voice settings, the current voice channel and its participants, servers and channels, and the camera and screen share state. **It does not read messages.**
- It only talks to the Discord app on this computer and to `discord.com`. Nothing goes to the author or third parties.
- **Disconnect** deletes everything at once; deleting the plugin does too. To remove the permission from your account: User Settings > Authorized Apps.

## Limits
- When the plugin disconnects (or the app closes), **Discord reverts** the voice settings the plugin changed.
- "Push to talk" only has an effect with Discord in that input mode.
- Discord accepts few connections per minute: while it is closed, the plugin retries every 30 seconds.
- Webhooks and soundboard were left for later.
- Rather not create an application? Use the **native keyboard shortcut** button with the keybind set in Discord (it does not show the state).

Tests: `cd node && npm run test:plugin-discord` (simulated Discord).
License: MIT ([LICENSE](LICENSE)).
