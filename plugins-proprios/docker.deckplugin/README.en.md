# Docker and ports

*[Português](README.md)*

Shows containers and Compose projects with live state, starts or stops the one you choose and warns when a port on your computer stops answering. Unofficial project, not affiliated with Docker, Inc.

| Button | What it does | What it shows |
|---|---|---|
| Docker: container | one container or Compose project chosen for the key. Stopped: one tap starts it. Running: **tap twice** (within 5 s) to stop it | running, starting, unhealthy (healthcheck), restarting, paused, stopped, part of the project (`1/3`) |
| Docker: list | browses containers, projects or both. Knob: turn to browse, press to jump to the next one with a problem or stopped. Key: each tap shows the next one | the item's state and position (`2/7`) |
| Port up | checks every 2 s whether a local TCP port answers (127.0.0.1 or ::1). A tap checks right away | up, down, **went down** (blinking red background, until it comes back or you tap) |

- Only the container (or project) chosen for the key is affected, with `docker start`, `docker stop` and `docker unpause`. The plugin never removes, recreates or changes containers. The list never starts or stops anything.
- For a Compose project, if **any** of its containers is running, a tap asks to **stop**; it only starts when all are stopped. `depends_on` order is not followed when starting.
- The port is only probed: no process is ever killed.
- The went-down warning shows on the key itself; the app shows no notification on other pages. A drop is noticed even while the page is not on the device, and the key is red when you return.
- Made for the JC1060P470C (7"), ES3C28P (3.5"), MiraBox N4 Pro and Ulanzi D200/D200H (checked on the N4 Pro only, see Tests). Where there is no knob, everything is done with keys.

## Install
In the app: **Settings > Third-party Plugins > Install from GitHub** and paste:

```
https://github.com/loez/stream-deck-esp/tree/main/plugins-proprios/docker.deckplugin
```

## Setup
Drag a plugin button onto the grid (the list can also go on a knob). For **container**, pick the container or project; for **port**, type the number. To show the name as device text, tick "show on the device the text sent by the plugin".

The plugin looks for `docker` where Docker Desktop, OrbStack, Rancher Desktop, Homebrew and the system install it, then in `PATH`. It uses your user's current Docker context. Variables set only in a terminal (such as `DOCKER_HOST`) do not reach an app opened from the system menu.

## Warnings on the key
| On the key | Meaning | What to do |
|---|---|---|
| NO DOCKER | `docker` was not found | install Docker |
| STOPPED / DOCKER | the Docker service does not answer | start Docker; the button recovers by itself |
| DENIED | no permission (common on Linux) | join the `docker` group and log in again |
| NOT FOUND | the chosen container was removed or renamed | choose another |
| FAILED | Docker refused the start/stop | see the plugin log on the Plugins screen |

## Tests
Checked by the author on 31 December 2026, on macOS, on the MiraBox N4 Pro (including the port key). There are also automated tests with a fake Docker and temporary ports (`node node/test/plugin-docker.ts`). **Not tested yet:** D200H, ESP32, Windows and Linux.
