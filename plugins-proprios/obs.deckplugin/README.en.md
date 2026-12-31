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

## Setup
1. In OBS: **Tools > WebSocket Server Settings > Enable**. **Show Connect Info** has the port and password.
2. In the button settings enter the computer (this one by default), the port (4455) and the password, then click **Connect**. It applies to every button of the plugin.

The password is kept in an app settings file on this computer, readable only by your user. It is not part of backups or logs. The OBS protocol does not encrypt the connection: for OBS on another computer, use it only on your own network.
