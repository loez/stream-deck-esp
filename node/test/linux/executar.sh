#!/usr/bin/env bash
# Roda DENTRO de um barramento D-Bus de sessão (dbus-run-session): sobe um PulseAudio com saída virtual e o player MPRIS falso e executa test/linux-media.ts e test/linux-open.ts (este num X virtual). PYBIN = python com dbus-next.
set -e
cd "$(dirname "$0")/../.."
pulseaudio --start --exit-idle-time=-1 --disallow-exit --load="module-null-sink sink_name=virt" >/dev/null 2>&1 || pulseaudio -D --exit-idle-time=-1
sleep 1; pactl set-default-sink virt || true
pactl load-module module-null-sink sink_name=micbase >/dev/null && pactl load-module module-remap-source source_name=vmic master=micbase.monitor >/dev/null && pactl set-default-source vmic   # microfone virtual
"${PYBIN:-python3}" test/linux/mpris_mock.py & sleep 2
node test/linux-media.ts
node test/linux-mic.ts
node test/update.ts
Xvfb :99 -screen 0 800x600x24 >/dev/null 2>&1 &
XVFB=$!; trap 'kill $XVFB 2>/dev/null' EXIT; sleep 1
DISPLAY=:99 timeout 120 node test/linux-open.ts
