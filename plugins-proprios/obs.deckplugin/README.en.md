# OBS Studio

Buttons for OBS Studio over the **WebSocket server built into it** (OBS 28 or newer, obs-websocket 5 protocol). Unofficial project, not affiliated with the OBS Project.

| Button | What it does | What it shows |
|---|---|---|
| Scene | switches to the chosen scene | highlights the live scene |
| Record | starts or stops recording | recording / paused |
| Pause recording | pauses or resumes | paused |
| Stream | starts or ends the stream | live |
| Mute source | mutes or unmutes an audio source | crossed-out mic when muted |
| Virtual camera | turns it on or off | on |
| Save replay | saves the replay buffer (it must be running in OBS) | |

## Install
In the app: **Settings > Third-party Plugins > Install from GitHub** and paste:

```
https://github.com/loez/stream-deck-esp/tree/main/plugins-proprios/obs.deckplugin
```

## Setup
1. In OBS: **Tools > WebSocket Server Settings > Enable**. **Show Connect Info** has the port and password.
2. In the button settings enter the computer (this one by default), the port (4455) and the password, then click **Connect**. It applies to every button of the plugin.

The password is kept in an app settings file on this computer, readable only by your user. It is not part of backups or logs. The OBS protocol does not encrypt the connection: for OBS on another computer, use it only on your own network.
3. Drag a plugin button onto the grid. In **OBS: scene** pick the scene; in **OBS: mute source**, the audio source. The lists come from the connected OBS.

## If it does not connect
| On the key | Meaning | What to do |
|---|---|---|
| OBS OFF | OBS closed, WebSocket server off or wrong address/port | open OBS and check step 1; the plugin retries every 4 s |
| PASSWORD | OBS refused the password | type it again and click **Connect** |
| SCENE? / AUDIO? | nothing chosen yet | open the button and choose |

- The OBS port (4455 by default) cannot be the app's (8765); see [another program on the same port](../../docs/en/INSTALL.md#another-program-on-the-same-port).
- Other vendors' OBS plugins (MiraBox, Ulanzi) are not needed.

## Tested on
Real OBS on macOS, by the author on 31 December 2026, on the JC1060P470C, the N4 Pro and the D200H, plus automated tests with a fake OBS (`npm run test:plugin-obs`). **Not tested yet:** Windows, Linux, OBS on another computer and switching scene collections with a real OBS (fixed after that check).
