# Stream Deck ESP

**Um deck de macros para placas ESP32 com tela de toque (S3 e P4) e para decks USB (MiraBox N4 Pro, Ulanzi D200/D200H), controlado pelo seu próprio computador (macOS, Windows ou Linux).**
Toque num botão da telinha e o computador abre um app, manda um atalho, muda o volume, chama um webhook, liga uma luz do Home Assistant… sem nuvem e sem conta.

*[Read in English](README.md)*

> Projeto comunitário independente. Sem vínculo, aval ou patrocínio da Elgato, Corsair, Ulanzi ou MiraBox (veja o [NOTICE.md](NOTICE.md)).

## O que faz
- **Título em cima ou embaixo** em cada botão (embaixo é o padrão); a tecla `Delete` apaga o botão selecionado, como a lixeira.
- **Botões com imagem e nome**, em grade de 2×2 até 8×6 (o que cabe depende do tamanho da tela, para o dedo acertar). Dá para juntar botões em maiores e usar GIFs animados (até 10 MB, 2048×2048 pixels, 600 quadros e 100 milhões de pixels somando os quadros).
- **Telas grandes (7", até 48 botões):** barra fixa que aparece em todas as páginas, blocos prontos (relógio, clima, tocando agora, monitor de recursos, mixer de áudio por app), modelos de página e perfis de atalhos para VS Code, Figma, Photoshop, Premiere e Chrome ([detalhes](docs/TELA-GRANDE.md)).
- **Perfis por placa:** cada tamanho de tela usa o seu perfil (páginas e grade). Ao trocar de placa, o servidor monta uma cópia com os botões reposicionados; se não couberem, avisa ([detalhes](docs/PERFIS.md)). A importação de backup segue a mesma regra.
- **Páginas e pastas**, com botões próxima/anterior/início/voltar/ir para; a página pode trocar **sozinha conforme o app em foco**.
- **Ações:** abrir/fechar app, abrir URL, atalho de teclado, digitar texto, teclas de mídia e volume, sequências de ações (em ordem, todas juntas, alternar, sorteio), webhook, Home Assistant, MQTT.
- **Abrir arquivo ou pasta** com o programa padrão (programas e scripts pedem a mesma permissão de "Executar comando").
- **Mudo do microfone** com o estado real na tecla, **cronômetro e contagem regressiva**, botões **alternar** com ícone e título por estado ([detalhes](docs/COMANDOS.md)) e **copiar/duplicar** botões e páginas ([detalhes](docs/PERFIS.md)).
- **Executar comando** (desligado por padrão, macOS/Windows/Linux): veja [docs/COMANDOS.md](docs/COMANDOS.md).
- **Na placa:** segurar um botão executa uma ação alternativa; deslizar o dedo troca de página; controles deslizantes (volume).
- **Fundo atrás dos botões:** uma imagem por página ou para todas, dentro dos botões; no MiraBox N4 Pro, imagem, GIF ou vídeo como uma imagem só atrás das teclas e da faixa. Nas placas ESP e no D200, cada botão também pode ter a própria imagem.
- **Widgets:** relógio, clima, tocando agora (capa, título, artista), monitor de recursos (CPU, GPU, RAM, disco, rede e bateria). Botões mostram estado (luz ligada/desligada, mudo).
- **Carrossel (opcional):** um botão alterna entre 2 a 8 widgets, monitores ou plugins, ao tocar, ao segurar ou sozinho ([detalhes](docs/CARROSSEL.md)).
- **Biblioteca de ícones offline:** ~2.100 ícones de interface (Lucide) e ~3.500 logos de marcas (Simple Icons) embutidos, com busca e filtros — nada é buscado na internet.
- **Modo autônomo:** com o computador desligado, a placa vira relógio/clima de mesa e ainda executa botões de webhook / Home Assistant / MQTT sozinha.
- **Conexão por cabo USB** (HTTP pela porta serial) como alternativa ao Wi-Fi.
- **Screensaver ao bloquear o computador:** fotos, relógio e o aviso "Bloqueado", ou a tela apagada, escolhido por aparelho; bloqueado, nada é executado ([detalhes](docs/PLATAFORMAS.md#com-o-computador-bloqueado-apagar-ou-screensaver)).
- **Atualização pelo app:** avisa quando sai versão nova e atualiza com um clique, em macOS, Windows e Linux; nada é instalado sem o clique ([detalhes](docs/INSTALAR.md#atualizações)).
- **Acesso local só da sua conta:** outras contas do mesmo computador não abrem a página nem a API local sem a chave ([o que cobre e o que não cobre](SECURITY.md#local-accounts)).
- **API local, linha de comando e MCP:** consultar, trocar de página, tocar um botão já configurado e ajustar a tela, por script ou assistente; não edita botões nem roda botões de comando ([detalhes](docs/API.md)).
- **OBS Studio:** cenas, gravação, transmissão, áudio e câmera virtual por um [plugin nosso](plugins-proprios/obs.deckplugin/README.md).
- **Eventos do computador para plugins** (opcionais): bloqueio, suspensão, app em foco e apps abertos ou fechados ([para quem cria](docs/PROTOCOLO-PLUGIN.md#21-eventos-do-computador-opcionais)).
- **Ajustes por botão e por placa:** cor e tamanho do título, "Alternar" entre sequências de passos e apagar a tela da placa ESP depois de um tempo sem toque.
- **Plugins feitos por nós**, instalados pelo endereço do GitHub: bateria da placa, OBS Studio, Tocador Remoto (para Spotify), Casa Inteligente (Tuya, ainda não testado), Projetor JMGO, Painel do Claude Code (estado das sessões, só mostra), Soundboard (os seus arquivos de som), GitHub (só leitura) e Docker e portas; há também um espaço para os da comunidade ([lista](docs/PLUGINS.md)).
- **Telas de configuração dos plugins** no tema escuro do app, separando "este botão" de "todos os botões"; e avisos e alertas curtos dos plugins, que aparecem nos aparelhos e na página ([para quem cria](docs/PROTOCOLO-PLUGIN.md#22-onde-toast-e-alert-aparecem)).
- **Plugins** (formato próprio `*.deckplugin`; plugins do Ulanzi Studio podem ser importados por compatibilidade), backup/restauração de toda a configuração, interface em português e inglês.

## MiraBox N4 Pro (experimental)
Além das placas ESP32, o mesmo app controla o **MiraBox N4 Pro**, um deck USB comercial, sem o programa oficial. ESP e N4 podem funcionar juntos, cada um com suas páginas e perfis.
- **10 teclas** com imagem, ação ao tocar e ação ao segurar.
- **Faixa touch** com 4 trechos (mostram o estado dos knobs ou viram botões) e deslizar para trocar de página.
- **4 knobs** com LED: volume do sistema ou do Spotify/Apple Music (macOS), brilho, linha do tempo, ações por sentido, troca de página, plugins.
- **Fundo** com imagem, GIF ou vídeo (MP4 H.264 ou WebM, até 20 s) como uma imagem só atrás das teclas e da faixa, com recorte na própria página ([detalhes](docs/N4PRO.md#fundo-imagem-gif-ou-vídeo)).
- Apaga quando o computador dorme ou a tela é bloqueada; no bloqueio, pode mostrar um [screensaver](docs/PLATAFORMAS.md#com-o-computador-bloqueado-apagar-ou-screensaver) (porta-retrato com relógio).

Testado só no macOS. Vem nos pacotes das [Releases](https://github.com/loez/stream-deck-esp/releases) a partir da v1.4.0 ([como usar](docs/INSTALAR.md#mirabox-n4-pro)). Uso completo e referências: [docs/N4PRO.md](docs/N4PRO.md).

## Ulanzi D200 / D200H (experimental)
O mesmo app também controla o **Ulanzi D200H** (e, em princípio, o D200) pelo cabo USB, sem o Ulanzi Studio. Pode funcionar junto com a placa ESP e o N4, cada um com as suas páginas e perfis.
- **13 teclas e uma janela larga**, todas com imagem, ação ao tocar e ação ao segurar.
- Páginas, pastas, widgets, perfis por app e backup, como nos outros aparelhos. Botões de plugin são aceitos; ações que só funcionam em knob ficam escondidas, porque o aparelho não tem knobs.
- Brilho e repouso ajustados na página de configuração; tela apagada quando o computador dorme ou é bloqueado (ou screensaver no bloqueio, também nas placas ESP).
- GIF animado, com limites: até 4 teclas ao mesmo tempo, cerca de 4 quadros por segundo ([detalhes](docs/D200.md)).

**Testado até aqui:** no **macOS**, teclas, imagens, barra fixa, carrossel e uso básico num único D200H (firmware 5.3.6), com o app empacotado abrindo e conectando; no **Linux (Manjaro / KDE Plasma Wayland)**, testado por um colaborador num **D200**: regra udev, app empacotado (incluindo início automático minimizado), 13 teclas, janela larga (458×196), barra fixa (linha inteira e só as 3 teclas), carrossel, monitor de recursos (CPU, GPU, RAM, disco e rede), plugins nativos (inclusive imagem larga mantendo proporção). Disco, rede e a proporção dos ícones saíram na v1.8.0. Também testados: atalhos/app em foco no Wayland (`ydotool` e `kdotool`), temas de ícones e bloqueio de tela via D-Bus. **Ainda não testado no aparelho:** suspensão do computador, uso prolongado, Windows, bateria no monitor de recursos (testado em desktop) e outros ambientes Linux além de KDE Plasma Wayland. Vem nos pacotes das [Releases](https://github.com/loez/stream-deck-esp/releases) a partir da v1.6.0. Com o nosso app fechado, o aparelho volta à tela dele. Como usar e referências: [docs/D200.md](docs/D200.md).

## Como funciona
```
 placa ESP32-S3 ou P4 (firmware, src/)  <--Wi-Fi (mDNS) ou cabo USB-->  app de desktop (Electron + servidor Node, node/ e app/)
   desenha os botões (LVGL), lê o toque                            página de configuração em http://localhost:8765, executa as ações
```
A placa acha o app por mDNS (`_streamdeck._tcp`), baixa as imagens dos botões e avisa os toques. O servidor calcula o layout pelo tamanho/densidade da tela que a placa informa, então a mesma lógica serve a painéis diferentes.

## Hardware suportado
- **LCDWiki ES3C28P** (Fikra "Preta"): ESP32-S3, tela 2,8" 320×240 ILI9341 + toque FT6336G, 16 MB de flash, 8 MB de PSRAM — a placa de referência, testada. Grade padrão 4×2.
- **Guition JC1060P470C**: ESP32-P4 (módulo JC-ESP32P4-M3), tela 7" 1024×600 MIPI-DSI (JD9165) + toque GT911, 16 MB de flash, 32 MB de PSRAM, Wi-Fi pelo ESP32-C6 da placa — a "placa grande": grade de até 8×6 (48 botões). Imagem, toque, Wi-Fi, pareamento, cabo USB e a tela grande: testada ([notas e armadilhas](docs/hardware/JC1060P470.md)). A partir da v1.12.0 a Release traz o firmware dela ([como gravar](docs/FIRMWARE.md)); também dá para compilar com `pio run -e jc1060p470 -t upload`. Cuidado nos dois casos: grava bootloader e tabela de partições; faça antes o backup da flash e **não grave** se a placa tiver um lançador ou outro sistema de várias aplicações. Só uma placa fica conectada por vez; cada tamanho de tela usa o seu [perfil](docs/PERFIS.md).
- **MiraBox N4 Pro** (experimental, opcional): deck USB comercial com 10 teclas, faixa touch e 4 knobs, usado direto pelo servidor, sem o programa oficial. Testado só no macOS ([detalhes e referências](docs/N4PRO.md)). Sem vínculo com a MiraBox.
- **Ulanzi D200H / D200** (experimental, opcional): deck USB comercial com 13 teclas e uma janela larga, usado direto pelo servidor. D200H testado no macOS; D200 testado no Linux (Manjaro / KDE Plasma Wayland) por um colaborador ([detalhes e referências](docs/D200.md)). Sem vínculo com a Ulanzi.
- **Outras placas:** o firmware é portável (um `src/board_<nome>.cpp` por placa). Precisa de ESP32-S3 ou ESP32-P4 com PSRAM e tela de toque. Veja [docs/ADAPTAR-PLACA.md](docs/ADAPTAR-PLACA.md).

## Começando
1. **App:** baixe o pacote do seu sistema na página de Releases (macOS `.dmg`, Windows `.zip`, Linux `.tar.gz`; para o app sem assinatura veja [docs/INSTALAR.md](docs/INSTALAR.md)). Ou rode do código: `cd node && npm ci && npm start` e abra <http://localhost:8765>.
2. **Firmware:** grave o binário pronto da Release da sua placa com o `esptool` ([docs/FIRMWARE.md](docs/FIRMWARE.md)) ou compile você mesmo: `pip install platformio` e, com a placa ligada por USB, `pio run -t upload` (ES3C28P) ou `pio run -e jc1060p470 -t upload` (JC1060P470C). (Faça antes o backup do firmware de fábrica: [ES3C28P](docs/hardware/ES3C28P.md), [JC1060P470C](docs/hardware/JC1060P470.md).)
3. **Wi-Fi:** no primeiro boot a placa abre o próprio portal Wi-Fi para escolher a rede. Enquanto não conecta ao app, ela mostra o logo do projeto e "Procurando o computador…".
4. **Parear:** no app, clique em **Parear placa** e a placa recebe a chave de acesso. Pronto: configure os botões na página.

## Desenvolvimento
```bash
cd node && npm ci && npm test          # testes do servidor (npm run test:ci = subconjunto portável do CI)
cd app  && npm ci && npm run dev       # app de desktop em desenvolvimento (npm run dist = empacota para o seu sistema)
pio run                                 # compila o firmware (com -t upload grava)
```
O CI (GitHub Actions) roda os testes do servidor em macOS/Windows/Linux, um teste de mídia real (PulseAudio + MPRIS) no Linux e de PowerShell no Windows, compila o firmware das duas placas e empacota o app.

## Estado por sistema
| | macOS | Linux | Windows |
|---|---|---|---|
| Servidor, testes, empacotamento | testado no hardware | testado no CI e no Docker; app usado por um colaborador num desktop real (Manjaro / KDE Plasma Wayland com D200) | testado no CI |
| Atalhos, mídia, troca por app em foco | testado | `xdotool`/`playerctl`/`pactl` (mídia no CI); Wayland testado no KDE Plasma com `ydotool` e `kdotool` | PowerShell; **efeitos ainda não confirmados numa máquina real** |
Detalhes e um roteiro de teste manual para o Windows: [docs/PLATAFORMAS.md](docs/PLATAFORMAS.md).

## Documentação
[Instalar](docs/INSTALAR.md) · [Aparelhos: medidas e armadilhas](docs/APARELHOS.md) · [Plataformas](docs/PLATAFORMAS.md) · [Notificações do navegador](docs/NOTIFICACOES.md) · [Modo autônomo](docs/MODO-AUTONOMO.md) · [Perfis por placa](docs/PERFIS.md) · [Protocolo USB](docs/PROTOCOLO-USB.md) · [Controles deslizantes](docs/CONTROLES-DESLIZANTES.md) · [Tela grande](docs/TELA-GRANDE.md) · [Carrossel](docs/CARROSSEL.md) · [Executar comando](docs/COMANDOS.md) · [API local, CLI e MCP](docs/API.md) · [Lista de plugins](docs/PLUGINS.md) · [Criar plugin](docs/CRIAR-PLUGIN.md) · [Plugin Bateria da Placa](docs/PLUGIN-BATERIA.md) · [Protocolo de plugins](docs/PROTOCOLO-PLUGIN.md) · [Traduções](docs/TRADUCAO.md) · [Gravar o firmware](docs/FIRMWARE.md) · [Adaptar a outra placa](docs/ADAPTAR-PLACA.md) · [Notas de hardware](docs/hardware/)

## Segurança
O servidor escuta em todas as interfaces para a placa alcançá-lo, mas a página de configuração aceita **só localhost, da sua própria conta do sistema**; a placa se autentica com um token obtido numa janela de pareamento de 90 s. Não exponha a porta 8765 fora da sua rede local. **Plugins executam código com as permissões do seu usuário**: instale só os de confiança. O modo autônomo guarda segredos de webhook/Home Assistant/MQTT em claro na flash da placa; nunca publique um dump da flash. Veja [SECURITY.md](SECURITY.md).

## Privacidade: verificação de atualização
O app pergunta ao GitHub se há uma release mais nova (ao abrir e a cada 6 horas). Não envia conta, chave nem identificador, nada é instalado sem o seu clique e dá para desligar no menu do ícone ou em Configurações ([detalhes](docs/INSTALAR.md#atualizações)).

## Créditos
Quem fez: [CONTRIBUTORS.md](CONTRIBUTORS.md). Referências dos decks USB: [MiraBox N4 Pro](docs/N4PRO.md#referências) · [Ulanzi D200/D200H](docs/D200.md#referências).

## Licença
MIT — veja [LICENSE](LICENSE). Componentes de terceiros: [NOTICE.md](NOTICE.md).
