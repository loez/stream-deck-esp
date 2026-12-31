#!/usr/bin/env bash
# A parte do macOS feita neste computador, no lugar do runner do GitHub (só para commits e versões do próprio projeto).
#   tools/mac-local.sh            valida o commit atual: tipos, testes, empacotamento e carga do módulo nativo
#   tools/mac-local.sh vX.Y.Z     o mesmo a partir da tag, confere o pacote e anexa o .dmg e o .zip à Release (espera ela existir)
# Trabalha numa cópia temporária limpa: nada que esteja só na sua pasta entra no pacote.
set -euo pipefail
cd "$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
[[ "$(uname -s)" == Darwin ]] || { echo "rode num Mac"; exit 1; }
tag="${1:-}"; ref="${tag:-HEAD}"
tmp="$(mktemp -d)"; src="$tmp/src"
trap 'git worktree remove --force "$src" >/dev/null 2>&1 || true; rm -rf "$tmp"' EXIT
[[ -z "$tag" ]] || git fetch -q origin --tags   # a tag é criada pelo workflow release
git worktree add -q --detach "$src" "$ref"
(cd "$src/node" && npm ci --no-audit --no-fund && npm run typecheck && npm run test:ci && npm run test:i18n)
(cd "$src/app" && npm ci --no-audit --no-fund && npm run release && node scripts/smoke-hid.mjs)
app="$(echo "$src"/app/dist/Stream\ Deck\ ESP-darwin-*/Stream\ Deck\ ESP.app)"
codesign --verify --deep --strict "$app"
# o pacote é público: nada deste computador pode ir dentro
if grep -r -a -l -e "$HOME" -e "/Users/$(id -un)" "$app"; then echo "o pacote tem caminhos deste computador"; exit 1; fi
if [[ -z "$tag" ]]; then echo "== macOS ok em $(git rev-parse --short HEAD)"; exit 0; fi
echo "== esperando a Release $tag"
for _ in $(seq 120); do gh release view "$tag" >/dev/null 2>&1 && break; sleep 30; done
gh release upload "$tag" "$src"/app/dist/*.dmg "$src"/app/dist/*.zip --clobber
echo "== anexado a $tag"
