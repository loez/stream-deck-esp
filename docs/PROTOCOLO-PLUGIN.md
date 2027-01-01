# Protocolo de plugins do Stream Deck ESP (v2) e SDK

*[English](en/PLUGIN-PROTOCOL.md)*

Este documento define **o que um plugin pode fazer** e como ele fala com o app. O **SDK** (`sdk/deck-plugin.mjs`, para o serviço do plugin, e `/deck-ui.js`, para a tela de configuração) é a forma de escrever plugins;
o protocolo abaixo é o que ele fala com o host (o servidor, `node/src/plugins.ts`, codificação em `node/src/plugin-protocol.ts`). Formato da pasta, manifesto, instalação (URL do GitHub, .zip), hot-reload, HTTP local e receitas: `CRIAR-PLUGIN.md`.

> **Independência (plugins).** Nos plugins, nada do projeto depende do SDK ou do protocolo do Ulanzi Studio (o suporte USB ao aparelho [D200](D200.md) é outra coisa: protocolo levantado pela comunidade). O host só conhece eventos internos; a língua nossa (esta, v2) e a **legada do Ulanzi** viram os mesmos eventos.
> A língua legada continua aceita **só para importar e rodar plugins feitos para o Ulanzi Studio** (seção 7).

## 1. Conceitos
- **Plugin**: pasta `*.deckplugin` com `plugin.json` e um serviço Node (`main`). O host o inicia quando algum botão usa uma ação dele e o reinicia se cair.
- **Ação**: o que um botão faz (declarada em `actions` do `plugin.json`). **Botão**: uma atribuição de ação a uma posição; identificado pelo **`id`** (o id da atribuição, um UUID que o host guarda em `config.json` junto com as configurações). `key` = `coluna_linha`.
- **Tecla ou knob** (aparelhos com knobs, como o MiraBox N4 Pro): cada ação declara `controllers` no `plugin.json` (`["Keypad"]`, o padrão; `["Encoder"]`; ou os dois). Tecla e trecho da faixa de toque exigem `Keypad`; knob exige `Encoder`. O aperto do knob é da mesma instância que o giro (atribuir um plugin ao knob limpa a ação de aperto que estava lá; dá para definir outra depois, e ela passa a valer no lugar). Nesses aparelhos, fora das teclas, `key` é `i_2` (faixa), `i_3` (knob) ou `i_4` (deslize).
- **Configuração do botão** (`settings`): JSON salvo pelo host por botão. **Configuração global**: JSON por plugin. Segredos: arquivo `config.json` na pasta do plugin (0600, nunca servido).
- **Tela de configuração (UI)**: HTML opcional por ação (`ui` no `plugin.json`), aberto num iframe da página do app.

## 2. SDK do serviço (`sdk/deck-plugin.mjs`)
Copie o arquivo para dentro do plugin (o app não roda `npm install`). Zero dependências.

```js
import { Plugin } from './deck-plugin.mjs';
const plugin = new Plugin();            // endereço/porta: argumentos do processo; id: plugin.json da pasta atual
plugin.action('contador', {             // nome curto (o que vem depois do último ponto do id da ação) ou o id completo
  onAdd:      (b) => {},                // botão apareceu (b.settings = configuração salva)
  onRemove:   (b) => {},
  onPress:    (b) => {},                // toque; onDown/onUp = pressionar/soltar (quando chegam: CRIAR-PLUGIN.md, 6.1)
  onRotate:   (b, ticks, apertado) => {}, // knob girado (ticks > 0 = horário); b.controller === 'Encoder'
  onSettings: (b, settings) => {},      // a configuração do botão mudou
  onActive:   (b, ativo) => {},         // o botão ficou visível ou saiu da tela (pause trabalho caro quando false)
  onMessage:  (b, payload) => {},       // mensagem da tela de configuração
});
```
Tratadores podem ser `async`; erro dentro deles vai para o log do plugin e **não derruba** o serviço.

| Objeto | Membro | O que faz |
|---|---|---|
| `Button` | `id`, `action`, `key`, `controller`, `settings`, `state`, `active` | `state` é área livre sua (não persiste) |
| | `set({ image, imageFile, gif, gifFile, state, text })` | muda ícone/texto; o que você não passa continua como estava |
| | `toast(msg)` · `alert()` | aviso curto · marca o botão como falho (seção 2.2) |
| | `save(settings)` | grava a configuração do botão (persiste; chama `onSettings` aqui e na tela) |
| | `sendToUI(payload)` | manda uma mensagem à tela de configuração aberta deste botão |
| `Plugin` | `list([ação])` | todos os botões atribuídos, visíveis ou não (`b.active`) |
| | `on(evento, fn)` · `watchApps(apps)` | eventos do computador (seção 2.1) |
| | `onGlobalSettings(fn)` | a configuração global mudou ou foi lida |
| | `getGlobal()` → Promise · `setGlobal(obj)` | configuração global do plugin |
| | `openUrl(url[, params])` · `hotkey('cmd+shift+4')` | abrir endereço http/https · atalho (`cmd` vira Ctrl fora do Mac) |
| | `language` · `log(msg, nível)` · `ready` · `onClose` | idioma do app (`'pt-BR'` ou `'en'`, vem em `argv[4]`) · log do plugin · promessa da conexão · o padrão é sair junto com o host |

`image` aceita data URI (PNG/JPG/GIF/SVG) ou `Buffer` PNG; `gif` aceita base64 ou `Buffer` (anima o botão); `*File` são caminhos dentro da pasta do plugin. Ícone quadrado, 144x144 por padrão.
`text` (com `\n`) é desenhado **pelo host** por cima do ícone, só se o usuário marcou "mostrar texto do plugin" no botão. Reenviar o mesmo ícone não custa nada; não mande `set` em alta frequência.

### 2.1 Eventos do computador (opcionais)
O plugin só recebe o que **declarar** em `events` no `plugin.json`. Quem não declara não recebe nada, e sem nenhum interessado o app não consulta nada a mais.
```json
{ "events": ["lock", "unlock", "suspend", "resume", "frontApp", "appLaunch", "appExit"],
  "apps": ["com.spotify.client", "spotify.exe", "spotify"] }
```
```js
plugin.on('lock', () => {});                       // também: 'unlock', 'suspend', 'resume'
plugin.on('frontApp', (app) => {});                // app = { id, name }
plugin.on('appLaunch', (app) => {});               // app.id = o item da sua lista que casou
plugin.on('appExit', (app) => {});
plugin.watchApps(['obs', 'obs64.exe', 'com.obsproject.obs-studio']);   // troca a lista (substitui "apps"; até 32)
```
| Evento | Quando | Ao conectar |
|---|---|---|
| `lock` · `unlock` | a tela bloqueou · desbloqueou | recebe `lock` se já estiver bloqueada |
| `suspend` · `resume` | o computador vai suspender · acordou (o aviso de `suspend` pode não chegar a tempo) | nada |
| `frontApp` | o app em foco mudou | o app que está na frente |
| `appLaunch` · `appExit` | um app **da sua lista** abriu · fechou (verificado a cada 3 s) | `appLaunch` de cada um que já está aberto |

Do app só vão o identificador e o nome, **nunca o título da janela**. Os eventos são avisos: o plugin só os recebe enquanto está rodando (há algum botão usando uma ação dele).

**Como identificar um app** (sem diferenciar maiúsculas; ponha na lista o nome de cada sistema que quiser atender):

| Sistema | `frontApp` (`id`) | `appLaunch`/`appExit` casam com | Observações |
|---|---|---|---|
| macOS | bundle id (`com.spotify.client`) | bundle id ou nome do app | só aplicativos do sistema (não comandos de terminal) |
| Windows | `spotify.exe` | nome do processo, com ou sem `.exe` | processo em segundo plano (bandeja) conta como aberto |
| Linux | classe da janela (`spotify`) | nome do processo ou do executável (lidos de `/proc`) | os dois nomes podem diferir (ex.: `google-chrome` e `chrome`) |

Onde não há como:
- `lock`, `unlock`, `suspend` e `resume` vêm do **app de desktop**: com o servidor avulso (`npm start`) eles não existem. No Linux, o bloqueio depende do D-Bus (ver [PLATAFORMAS.md](PLATAFORMAS.md)).
- `frontApp` usa a mesma detecção da troca de página por app. No Linux com Wayland ela precisa de `kdotool`, `hyprctl` ou `swaymsg`; no **GNOME Wayland não funciona** para apps Wayland nativos (no máximo aparecem os apps XWayland, e não há aviso quando o foco sai deles para um app nativo). `appLaunch`/`appExit` funcionam em qualquer ambiente Linux.

**Situação dos testes:** os eventos passam nos testes automáticos (leituras simuladas de cada sistema e o servidor real). Ainda **não foram conferidos** com bloqueio e suspensão reais nem numa máquina Windows ou num Linux de mesa.

### 2.2 Onde `toast` e `alert` aparecem
Os dois somem sozinhos; o texto vai até 90 caracteres. `alert` é o aviso vermelho (sem `toast` junto, o texto é "o plugin avisou uma falha").

- **Resposta a um toque** (chega até 700 ms depois do `run`): vira o resultado do toque. Com `alert`, o toque conta como falho (uma sequência para nele, salvo "continuar"; a subpasta não volta sozinha).
- **Depois disso, ou sem toque** (resposta de rede demorada, giro de knob, mensagem da tela): o `alert` marca o botão do `id`; o `toast`, que não leva `id`, vai para o último botão tocado do plugin (ou o primeiro que estiver na tela).

| Onde | Resposta a um toque | Fora de um toque |
|---|---|---|
| N4 Pro e D200H | faixa na tecla ou no trecho (~1,5 s), vermelha se falhou | a mesma faixa, por 4 s |
| Placa ESP32 (3,5" e 7") | aviso de texto e borda verde ou vermelha no botão | faixa sobre a imagem do botão por 4 s (chega na consulta seguinte, ~1,5 s; um GIF pausa enquanto isso) |
| Página de configuração | aviso no rodapé (vermelho se falhou) | o mesmo, e a faixa na prévia do botão |

Botão fora da tela (outra página): só a página de configuração mostra. Os LEDs do N4 não mudam.

## 3. SDK da tela de configuração (`/deck-ui.js`)
O app serve este script; a página do plugin só inclui. Ela recebe na URL `port`, `address`, `id`, `plugin`, `action`, `key`, `language` (em aparelhos com knobs, também `controller` e `device`; no objeto: `ui.controller`).
```html
<script src="/deck-ui.js"></script>
<script>
  const ui = new DeckUI();
  ui.onSettings((s) => { /* preencha o formulário com a configuração do botão (agora e quando mudar) */ });
  ui.onMessage((payload) => { /* mensagem do serviço (b.sendToUI) */ });
  ui.save({ cor: 'azul' });       // grava a configuração do botão
  ui.send({ type: 'teste' });     // manda ao serviço (onMessage do botão)
  // ui.getGlobal() -> Promise · ui.setGlobal(obj) · ui.onGlobalSettings(fn) · ui.ready · ui.id / ui.language / ui.controller / ui.device
</script>
```
A tela só consegue agir no **próprio** botão (o host ignora o `id` que ela mandar em mensagens).

### 3.1 Tema e altura da tela (`data-deck-kit`)
Ao servir o HTML de um plugin, o app aplica o seu tema escuro (o arquivo do plugin não muda):

| A tela | O que o app faz |
|---|---|
| tem `data-deck-kit` na tag `<html>` | nada: a tela traz o próprio tema |
| usa classes `uspi-` ou `sdpi-` (formato do Ulanzi) | inclui `/pi-theme.css` e `/pi-legacy.css` no fim do `<head>`, por cima do CSS dela |
| qualquer outra | inclui `/pi-theme.css` no começo do `<head>`, como base; o CSS do plugin continua valendo |

Arquivos em UTF-16 saem como estão. O quadro da tela acompanha a altura do conteúdo (de 90 a 3000 px).

Os nossos plugins usam `<html data-deck-kit>` e levam cópias de `node/web/pi-theme.css` (em `pi/theme.css`) e `node/web/pi-kit.js` (em `pi/kit.js`), para terem a mesma aparência também num app mais antigo. O `pi-kit.js` é opcional e o app não o serve: ele oferece `DeckKit()`, com textos em `data-pt`/`data-en`, o aviso "Salvo", linha de estado e botão de confirmação em dois cliques. `npm run test:pi-theme` confere as cópias.

## 4. O fio v2 (o que o SDK envia e recebe)
WebSocket `ws://127.0.0.1:<porta>` (a porta vem de `argv[3]`), mensagens JSON `{type, ...}`. Sem eco/confirmação. O botão é sempre `id` (mais `action` e `key` nas mensagens do host; `controller` em aparelhos com knobs).
Num knob: apertar = `button.down`, soltar = `button.up`, com `button.press` antes do `up` só se a ação também lista `Keypad` e o knob não foi girado apertado.

**Registro** (primeira mensagem): serviço `{type:'hello', protocol:2, role:'plugin', plugin:<id do plugin.json>}`; tela `{type:'hello', protocol:2, role:'ui', id:<id do botão>}`.

| Host → serviço | Vira no SDK |
|---|---|
| `button.add {id, action, key, settings}` | `onAdd` |
| `button.remove {id, action, key}` | `onRemove` |
| `button.down` · `button.press {settings}` · `button.up` (nessa ordem; o momento de cada um varia com o aparelho: CRIAR-PLUGIN.md, 6.1) | `onDown` · `onPress` · `onUp` |
| `button.rotate {ticks, pressed}` (knob) | `onRotate` |
| `button.active {active}` | `onActive` |
| `button.settings {settings}` (alguém salvou) | `onSettings` |
| `message {payload}` (da tela) | `onMessage` |
| `global.settings {settings}` (resposta a `global.get`, e a cada `global.set`, do serviço ou de uma tela) | resolve `getGlobal()` e chama `onGlobalSettings` |
| `event {event, app?}` (só para quem declarou; seção 2.1) | `on(evento, …)` |

| Serviço → host | Vem de |
|---|---|
| `button.set {id, image:{data \| file \| gif \| gifFile \| state}, text}` — estado completo do botão; `state` = índice em `states` do `plugin.json` | `Button.set` |
| `toast {message}` · `button.alert {id}` (seção 2.2) | `toast()` · `alert()` |
| `button.settings.save {id, settings}` · `button.settings.get {id}` | `save()` |
| `ui.send {id, payload}` (para a tela) | `sendToUI()` |
| `global.get` · `global.set {settings}` | `getGlobal()` · `setGlobal()` |
| `open {url, params}` · `hotkey {keys}` · `log {level, message}` | `openUrl()` · `hotkey()` · `log()` |
| `apps.watch {apps}` (só com `appLaunch`/`appExit` declarados) | `watchApps()` |

| Tela → host | Host → tela |
|---|---|
| `button.settings.save {settings}` · `button.settings.get` | `button.settings {settings}` (ao abrir e a cada mudança) |
| `plugin.send {payload}` (para o serviço) | `message {payload}` (do serviço) |
| `global.get` · `global.set {settings}` | `global.settings {settings}` |

## 5. Garantias e limites do host
- WebSocket só em 127.0.0.1; páginas só com `Origin` do próprio app; **uma conexão por plugin** (a primeira vence) e só de plugins que o próprio app iniciou.
- Plugins rodam com as permissões do usuário: importe só os que você confia. Só Node (24).
- Arquivos do plugin são servidos só de dentro da pasta dele e nunca `config.json`, `devices.json`, `channels.json`, `buttons.json`, `*.pem`, `package*.json`.

## 6. Mudar de versão
`protocol: 2` no `hello`. Mudanças compatíveis (campos novos) não mudam o número; o host ignora campos que não conhece.

## 7. Plugins do Ulanzi Studio (legado, mantido por compatibilidade)
O app **continua importando e rodando plugins feitos para o Ulanzi Studio** (pasta `*.ulanziPlugin` com `manifest.json`, serviço Node, tela com a biblioteca deles). Eles falam a língua antiga
(`{cmd, uuid, key, actionid}`), que o host traduz para os mesmos eventos internos (`node/src/plugin-protocol.ts`: `decodeUlanzi`/`encodeUlanzi`). A primeira mensagem (`connected` em vez de `hello`) escolhe a língua.
Nada disso é usado pelos plugins do projeto. Dois níveis de uso:

1. **Direto (sem mudar nada):** importe o plugin; ele roda como no Ulanzi Studio, com o SDK dele dentro da pasta.
2. **Adaptado (sem o SDK da Ulanzi):** `sdk/ulanzi-compat.mjs` implementa a classe `UlanziApi` (a do `plugin-common-node`) e a conexão estilo Ulanzi (`UlanziBridge`) **sobre o nosso SDK**. O script troca só o import:
```
node sdk/adaptar-plugin.mjs "<pasta-do-plugin>"             # copia o SDK para <plugin>/deck-sdk/ e troca os imports (guarda <arquivo>.pre-deck-sdk)
node sdk/adaptar-plugin.mjs "<pasta-do-plugin>" --desfazer   # volta ao original
node sdk/adaptar-plugin.mjs "<pasta-do-plugin>" --refazer    # volta à cópia .pre-deck-sdk e adapta de novo (se o plugin foi atualizado depois, essa cópia é antiga: use --atualizar)
```
Plugins **empacotados** (um `.js` minificado com o SDK da Ulanzi embutido, como o **Spotify**): o script troca só a classe do cliente do host dentro do bundle por uma sobre o nosso SDK. O remendo é preso ao texto exato do trecho original:
numa versão diferente do plugin ele **não altera nada** e avisa. Não há teste automatizado do remendo (só a conferência com o plugin real); ao atualizar o Spotify, reimporte e rode o script de novo.
**Telas de configuração (HTML):** `node sdk/migrar-tela.mjs "<pasta-do-plugin>" [--desfazer]` troca a biblioteca de navegador da Ulanzi (`libs/js/ulanziApi.js` e companhia) pelo nosso `/deck-ui.js` (guarda `<arquivo>.pre-deck-ui`; só edita a cópia instalada e a tela deixa de funcionar no Ulanzi Studio; se sobrar uma chamada que o script não sabe trocar, não grava nada).
Aplicado em plugins reais e conferido num navegador real (abrir, ler o que o serviço devolve, salvar e ver em `config.json`). Telas que ainda usam a biblioteca da Ulanzi (ex.: as 14 páginas do Spotify, bundles minificados) continuam na língua legada, que o host serve de dentro da pasta do plugin.
Na v2, a tela que salvou **não** recebe o próprio eco (só o serviço e as outras telas do botão): senão o formulário voltaria atrás enquanto o usuário digita.
Cobertura do legado: add/run/clear/setactive/settings/globais/mensagens da tela, ícones tipos 0-4, toast, hotkey, openurl, log e, nos aparelhos com knobs, `dialdown`, `dialup` e `dialrotate` (`rotateEvent`: `left`, `right`, `hold-left`, `hold-right`; um por passo), com `controller` nas mensagens. `selectdialog`, `openview` e os layouts de encoder (`$UA1` etc.) não existem aqui: no knob valem imagem e texto.

**Plugin adaptado antes do suporte a knobs:** os giros não chegam até atualizar a cópia do SDK dentro dele:
```
node sdk/adaptar-plugin.mjs "<pasta-do-plugin>" --atualizar   # só troca deck-sdk/; não mexe no código do plugin
```

## 8. Testes
- `cd node && npm run test:sdk` — o SDK contra um host falso e a camada `ulanzi-compat` (37 verificações, incluindo a tela e o plugin de exemplo).
- `npm run test:deck` — o host real com o protocolo v2: plugin escrito com o SDK, tela simulada, configuração do botão e global, segurança (id forjado, Origin, segunda conexão, id de outro botão), importação e remoção (39 verificações).
- `npm run test:plugins` — o host real com um plugin falso na língua legada do Ulanzi (98 verificações).
- `npm run test:pi-theme` — tema das telas de configuração: cópias iguais à fonte e onde o app o inclui.
- `npm run test:plugin-events` — eventos do computador: nada é consultado sem interessado, leitura de cada sistema e o servidor real com plugins que declaram ou não.
Exemplos: `docs/exemplo-plugin/ola-mundo.deckplugin` (contador na tecla e no knob, com tela de configuração) e `plugins-proprios/bateria-esp.deckplugin` (plugin real).
