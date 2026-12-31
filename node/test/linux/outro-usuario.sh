#!/usr/bin/env bash
# Acesso local por conta, de verdade: o servidor roda como o usuário "dono" e o usuário "outro" tem de ser recusado.
# Só DENTRO de um contêiner descartável (cria usuários): é chamado pelo rodar-docker.sh. Roda como root, com as dependências já instaladas.
set -euo pipefail
[ -f /.dockerenv ] || { echo "só dentro de um contêiner"; exit 1; }
cd "$(dirname "$0")/../.."
APP=$PWD
chmod 755 "$APP"
useradd -m dono; useradd -m outro
PORT=8875 WS=3975 D=/home/dono/dados P=/home/dono/plugins
mkdir -p $P; cp -r "$APP/../plugins-proprios/bateria-esp.deckplugin" $P/; chown -R dono: $P
ENV="DECK_DATA=$D DECK_CACHE=/home/dono/cache DECK_PLUGINS_DIR=$P DECK_PORT=$PORT DECK_PLUGIN_PORT=$WS DECK_NOMDNS=1 DECK_DRYRUN=1"
N=0
ok() { N=$((N + 1)); echo "  ok: $1"; }
fail() { echo "FALHOU: $1"; cat /tmp/srv.log; exit 1; }
# code USUARIO URL [args do curl...] -> código HTTP
code() { local u=$1 url=$2 extra=; shift 2; [ $# -eq 0 ] || extra=$(printf '%q ' "$@"); su "$u" -c "curl -s -o /dev/null -w '%{http_code}' $extra '$url'"; }
is() { local want=$1 name=$2; shift 2; local got; got=$(code "$@"); [ "$got" = "$want" ] && ok "$name" || fail "$name (veio $got, esperado $want)"; }
ws() { su "$1" -c "cd $APP && timeout 20 node -e \"const {WebSocket}=require('ws');const w=new WebSocket('ws://127.0.0.1:$WS',{headers:process.env.K?{'x-deck-owner':process.env.K}:{}});w.on('open',()=>{console.log('aberto');process.exit(0)});w.on('error',(e)=>{console.log('recusado');process.exit(0)})\""; }
start() { : > /tmp/srv.log; su dono -c "cd $APP && exec env $ENV node src/main.ts" > /tmp/srv.log 2>&1 & for _ in $(seq 100); do curl -s -o /dev/null "http://127.0.0.1:$PORT/" && return; sleep 0.2; done; fail "o servidor não subiu"; }
stop() { pkill -u "$1" -f 'node src/main.ts' || true; sleep 1; }

start
U=http://localhost:$PORT
is 200 "dono: a página" dono $U/
is 200 "dono: configuração" dono $U/api/config
is 200 "dono: backup com segredos" dono "$U/api/backup?secrets=1"
is 200 "dono: 127.0.0.1" dono http://127.0.0.1:$PORT/api/status
PID=$(su dono -c "curl -s $U/api/config" | node -pe 'JSON.parse(require("fs").readFileSync(0)).pages[0].id')
is 200 "dono: atribui um plugin a um botão" dono $U/api/button/$PID/0/plugin -X POST -H 'Content-Type: application/json' -d '{"plugin":"com.luiz.ulanzistudio.bateriaesp","action":"com.luiz.ulanzistudio.bateriaesp.brilhomenos"}'
for _ in $(seq 50); do su dono -c "curl -s $U/api/plugins" | grep -q '"ready":true' && break; sleep 0.2; done
su dono -c "curl -s $U/api/plugins" | grep -q '"ready":true' && ok "o plugin de bateria conecta no WebSocket" || fail "plugin não conectou: $(su dono -c "curl -s $U/api/plugins")"
su dono -c "curl -s -X POST $U/api/test/$PID/0" > /dev/null
for _ in $(seq 25); do su dono -c "curl -s $U/api/status" | grep -q '"pct":90' && break; sleep 0.2; done
su dono -c "curl -s $U/api/status" | grep -q '"pct":90' && ok "o plugin de bateria chama POST /api/display e o brilho muda" || fail "o brilho não mudou: $(su dono -c "curl -s $U/api/plugins")"
su dono -c "cd $APP && node test/access.ts" > /tmp/access.log 2>&1 && ok "test/access.ts como usuário comum: $(tail -1 /tmp/access.log)" || { cat /tmp/access.log; fail "test/access.ts"; }

for p in / /api/config /api/status "/api/backup?secrets=1" /api/notify/token /api/plugins; do is 403 "outro: GET $p recusado" outro "$U$p"; done
is 403 "outro: 127.0.0.1 recusado" outro http://127.0.0.1:$PORT/api/config
is 403 "outro: ligar comandos recusado" outro $U/api/commands -X POST -H 'Content-Type: application/json' -d '{"allow":true}'
is 403 "outro: instalar plugin recusado" outro $U/api/plugins/install-url -X POST -H 'Content-Type: application/json' -d '{"url":"a/b"}'
is 403 "outro: mudar botão recusado" outro $U/api/button/$PID/1 -X PUT -H 'Content-Type: application/json' -d '{"label":"x"}'
is 403 "outro: revogar o token recusado" outro $U/api/token/reset -X POST
su dono -c "curl -s $U/api/commands" | grep -q '"allow":false' && ok "nada mudou" || fail "a permissão de comandos mudou"
is 200 "dono continua entrando depois das recusas" dono $U/api/config
[ "$(ws dono)" = aberto ] && ok "dono: WebSocket dos plugins" || fail "dono: WebSocket"
[ "$(ws outro)" = recusado ] && ok "outro: WebSocket recusado" || fail "outro: WebSocket entrou"
su outro -c "cat $D/owner-key" >/dev/null 2>&1 && fail "outro leu a chave" || ok "outro não lê a chave"
su outro -c "cat $D/config.json" >/dev/null 2>&1 && fail "outro leu a configuração" || ok "outro não lê os arquivos"
K=$(cat $D/owner-key)
is 200 "com a chave (dada pelo dono) entra" outro $U/api/config -H "X-Deck-Owner: $K"
grep -q AVISO /tmp/srv.log && fail "o servidor ficou no modo aberto" || ok "sem aviso de modo aberto"

# pareamento pedido da própria máquina, inclusive pelo IP da rede
IP=$(hostname -I | awk '{print $1}')
is 200 "dono: abre o pareamento" dono $U/api/pairing/start -X POST
is 403 "outro: não pareia por localhost" outro $U/api/pair -X POST -H 'User-Agent: StreamDeckESP/1'
is 403 "outro: não pareia pelo IP da rede" outro http://$IP:$PORT/api/pair -X POST -H 'User-Agent: StreamDeckESP/1'
is 403 "outro: não pareia saindo por outro endereço de loopback" outro http://127.0.0.1:$PORT/api/pair -X POST -H 'User-Agent: StreamDeckESP/1' --interface 127.0.0.2
is 200 "dono: o mesmo pedido, pela própria conta" dono http://127.0.0.1:$PORT/api/pair -X POST -H 'User-Agent: StreamDeckESP/1' --interface 127.0.0.2
is 200 "dono: reabre o pareamento" dono $U/api/pairing/start -X POST
is 403 "outro: IP da rede continua fora da configuração" outro http://$IP:$PORT/api/config
is 200 "placa com token pelo IP da rede: como antes" outro http://$IP:$PORT/api/deck -H "X-Deck: $(cat $D/token)"
stop dono

# servidor rodando com sudo: o dono é quem chamou
: > /tmp/srv.log; env SUDO_UID=$(id -u dono) $ENV node src/main.ts > /tmp/srv.log 2>&1 & SRV=$!
for _ in $(seq 100); do curl -s -o /dev/null "http://127.0.0.1:$PORT/" && break; sleep 0.2; done
is 200 "como root via sudo: o dono entra" dono $U/api/config
is 403 "como root via sudo: outro não" outro $U/api/config
kill $SRV; wait $SRV 2>/dev/null || true
echo "acesso por conta: $N verificações ok"
