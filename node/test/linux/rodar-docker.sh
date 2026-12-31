#!/usr/bin/env bash
# Roda a validação de mídia, do microfone, de "Abrir arquivo ou pasta", da tecla Super e do acesso local por conta no Linux num contêiner (Docker): PulseAudio virtual + D-Bus de sessão + player MPRIS falso. Uso: bash test/linux/rodar-docker.sh   (dentro de node)
set -euo pipefail
cd "$(dirname "$0")/../.."
docker run --rm -v "$PWD":/src:ro -v "$PWD/../plugins-proprios":/plugins-proprios:ro node:24-bookworm bash -c '
  set -e
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -qq && apt-get install -y -qq pulseaudio pulseaudio-utils playerctl dbus xdotool xvfb x11-utils xdg-utils file python3-pip python3-venv procps curl >/dev/null
  python3 -m venv /opt/v && /opt/v/bin/pip install -q dbus-next
  mkdir /w && cd /src && tar --exclude=node_modules --exclude=out -cf - . | tar -xf - -C /w && cd /w
  npm ci --no-audit --no-fund >/dev/null
  PYBIN=/opt/v/bin/python dbus-run-session -- bash test/linux/executar.sh
  bash test/linux/outro-usuario.sh   # acesso local: um segundo usuário do sistema é recusado
'
