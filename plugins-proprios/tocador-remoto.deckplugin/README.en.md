# Remote Player (Tocador Remoto)

*[Português](README.md)*

Stream Deck ESP plugin that controls the player of your account and shows what is playing. **For Spotify.** Requires **Spotify Premium** and **your own Client ID**.
Not a Spotify product, not endorsed or reviewed by Spotify. Spotify is a registered trademark of Spotify AB.

## Actions
| Action | What it does |
|---|---|
| Play / Pause | plays or pauses; the key shows cover, title and artist (or just the icon, if you prefer) |
| Now playing | cover, title and artist; tap to **open the track in Spotify** |
| Next / Previous | changes track |
| Volume + / - / set | volume of the playing device |
| Mute (knob: volume) | mutes and restores; on a knob, turning changes the volume |
| Like | saves to or removes from Liked Songs |
| Repeat / Shuffle | toggles the mode |
| Play playlist | starts one of your playlists (or a pasted link) |

Covers and names are shown whole, with nothing drawn over them. To read the full name, enable "show the plugin text on the device" on the button.
**Keep a key with cover art (Play / Pause or Now playing) on the same page as the other controls:** Spotify's policy does not allow controlling playback without showing cover art, track data and attribution.

## Creating your app and getting the Client ID
1. Sign in at <https://developer.spotify.com/dashboard> with your **Premium** account and accept the developer terms.
2. Click **Create app**. Name and description are up to you (the name must **not** contain "Spotify"; e.g. "My deck").
3. Under **Redirect URIs** register exactly `http://127.0.0.1:8898/callback` (use `127.0.0.1`; `localhost` is not allowed).
4. Under **Which API/SDKs**, tick **Web API**. Save.
5. Open the app and copy the **Client ID** (32 letters and digits). Do **not** copy or use the *Client secret*.
6. In Stream Deck ESP, drag an action onto a button, select it, paste the Client ID, read and accept the terms and click **Log in**. Authorize in the browser.

The app you created is on the **Personal** tier: you plus up to five people you add in *User Management*, and the owner needs Premium. Personal, non-commercial use.
Do not share your Client ID. The login lasts **180 days**; after that the plugin asks you to log in again.

## Terms of use and privacy
- Personal, non-commercial use; software provided as is (MIT), without warranties. No warranties are made on behalf of Spotify, and all implied warranties of merchantability, fitness for a particular purpose and non-infringement regarding its platform, service and content are disclaimed.
- You may not modify, create derivative works of, decompile or reverse engineer the Spotify platform, service or content, to the full extent allowed by law.
- The author and you (owner of the registered app) are responsible for the plugin; Spotify and other third parties are not. Spotify is a third party beneficiary of these terms and may enforce them.
- Privacy: the Client ID and tokens stay on this computer, in `config.json` in the plugin folder (0600, left out of the app backup). The plugin reads what is playing, the device and volume, your playlists and whether the track is liked; covers and names stay in memory only. It only talks to Spotify servers. Nothing goes to the author or third parties; no ads, statistics or cookies.
- **Disconnect** (button settings) deletes everything at once; so does deleting the plugin. To remove the permission on your account: <https://www.spotify.com/account/apps/>. Questions: open an issue in the repository.

## Limits
- Commands apply to the active device; if nothing is playing, open the player first. Some devices do not allow volume changes.
- State is read every 5 s while playing and 15 s when idle, only with a visible button. If Spotify asks to wait (429), the plugin waits that long.
- Spotify changes its rules and API often; re-read the [Developer Terms](https://developer.spotify.com/terms) and [Developer Policy](https://developer.spotify.com/policy).

Tests: `cd node && npm run test:tocador` (a fake server instead of Spotify).
Code license: MIT ([LICENSE](LICENSE)). Spotify's icon is not covered by it ([resources/LOGO.md](resources/LOGO.md)).
