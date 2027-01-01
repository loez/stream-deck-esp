# Plataformas: macOS, Windows e Linux

*[English](en/PLATFORMS.md)*

O servidor, a página de configuração, o host de plugins, a renderização e o firmware são iguais nos três sistemas. O que muda fica em **`node/src/platform/`**
(`mac.ts`, `win.ts`, `linux.ts`; o `index.ts` escolhe pelo sistema, e `DECK_PLATFORM=darwin|win32|linux` força um, usado nos testes).
Nenhum outro arquivo chama `open`, `osascript`, `xdotool` etc.: tudo passa por `platform.*`.

| Recurso | macOS | Windows | Linux |
|---|---|---|---|
| Abrir / fechar app | `open`, `osascript` | `Start-Process`, `CloseMainWindow` (PowerShell) | `gio launch`/`gtk-launch` (.desktop), `pkill -x` |
| Abrir site | `open` | `Start-Process` | `xdg-open` |
| Atalho de teclado | System Events (precisa de **Acessibilidade**) | `SendKeys` | `xdotool key` (X11/XWayland); `wtype` ou `ydotool` (Wayland) |
| Digitar texto | cola com Cmd+V | cola com Ctrl+V | `xdotool type` (X11/XWayland); `wtype` ou `ydotool` (Wayland) |
| Mídia / volume | veja a tabela abaixo | `keybd_event` | `playerctl`, `pactl`/`wpctl`; reserva: teclas XF86 do `xdotool` |
| Brilho do monitor (ação de mídia) | tecla de brilho | WMI (só tela interna de notebook) | `brightnessctl` |
| App em foco (troca de página) | `lsappinfo` | `GetForegroundWindow` (um PowerShell residente) | `xdotool` (X11/XWayland); `kdotool` (KDE), `hyprctl` (Hyprland) ou `swaymsg` (Sway) no Wayland |
| Lista de apps e ícones | `/Applications`, `plutil`, JXA, `sips` | atalhos do Menu Iniciar (.lnk), `System.Drawing` | arquivos `.desktop` e tema de ícones ativo (com herança até `hicolor`) |
| Escolher pasta / .zip | `osascript` | diálogos do Windows Forms | `zenity` ou `kdialog` (senão, colar o caminho) |
| Abrir .zip de plugin | `ditto` (reserva: JS) | JS puro | JS puro |
| Importar do Ulanzi Studio | `~/Library/Application Support/Ulanzi/...` | `%APPDATA%\Ulanzi\...` | (não existe) |
| Anúncio mDNS para a placa | `dns-sd` (no app) | `bonjour-service` (JS, no servidor) | `bonjour-service` (JS, no servidor) |
| Monitor de recursos: GPU, rede e bateria do computador (CPU, RAM e disco vêm do Node) | `ioreg`, `netstat`, `pmset` | contadores do Windows, `Get-NetAdapterStatistics`, `Win32_Battery` (PowerShell) | `nvidia-smi` ou `/sys/class/drm` (AMD), `/proc/net/dev`, `/sys/class/power_supply` |
| Bateria, brilho e apagar a tela **da placa** | igual | igual | igual |
| [Abrir arquivo ou pasta](COMANDOS.md#ação-abrir-arquivo-ou-pasta) | `open` | `ShellExecute` (PowerShell) | `xdg-open` |
| [Executar comando](COMANDOS.md) | shell de login (`-lc`) | `cmd.exe` (`.ps1` pelo PowerShell) | shell de login (`-lc`) |

**"Cmd" vira Ctrl** fora do Mac (`cmd+c` copia nos três). `option` vira Alt.

**Tecla Windows / Super** (Windows e Linux): é o modificador `win` (ou `super`), diferente de `cmd`; `win+d` envia Win+D. Como o sistema costuma tomar esses atalhos antes de chegarem à página, aperte só a outra tecla e marque "com a tecla Windows" (ou "Super"). Atalhos gravados com essa tecla em versões anteriores ficaram salvos como `cmd` e continuam enviando Ctrl (não dá para distingui-los dos atalhos vindos de um Mac): grave-os de novo. O macOS não tem essa tecla e recusa o atalho com um aviso. O Windows ignora Win+L e Ctrl+Alt+Del enviados por programas. Versões anteriores do app não entendem `win` num backup.

## O que instalar
- **Windows:** nada (PowerShell 5.1 já vem no sistema). O firewall pergunta uma vez se o app pode usar a rede privada: permita (a placa precisa).
- **Linux:** `xdotool` (X11/XWayland), `playerctl` e `pactl` (mídia/volume; `wpctl` serve no PipeWire), `brightnessctl` (brilho), `zenity` ou `kdialog` (seletor de pasta), `xdg-utils`, `dbus-monitor` (`dbus`, para apagar N4/D200 ao bloquear a tela).
  No **Wayland**: para atalhos e digitar texto, use `wtype` (Sway, Hyprland e compositores wlroots) ou `ydotool` com `ydotoold` rodando (funciona em todos, inclusive **KDE Plasma** e **GNOME**, que não implementam o protocolo do `wtype`). Para troca automática de página por app em foco, use `kdotool` (KDE Plasma), `hyprctl` (Hyprland) ou `swaymsg` (Sway). No **GNOME Wayland não há** troca automática por app em foco (nenhuma dessas ferramentas funciona nele). Quando `wtype` e `ydotool` estão ausentes, cai em `xdotool` (só janelas XWayland).
  **Parcialmente testado:** `ydotool` (atalhos) e `kdotool` (app em foco) foram testados por um colaborador no Manjaro / KDE Plasma Wayland com um D200; `wtype`, Hyprland, Sway e GNOME ainda não foram confirmados em máquina real. No KDE/GNOME, texto com acento ou emoji é colado com Ctrl+V: instale `wl-clipboard` (em terminais, que colam com Ctrl+Shift+V, não funciona; um conteúdo que não seja texto na área de transferência se perde). O `ydotool` supõe teclado americano: em ABNT2 e outros layouts, pontuação (e letras, em layouts como AZERTY) pode sair trocada.
  No Linux, "fechar aplicativo" de um atalho que abre por interpretador (Python, Java...) encerra só o processo daquele programa; quando não dá para identificar o processo (ex.: `sh -c`, `snap run`), a ação recusa e avisa.
  O ícone da bandeja precisa de uma extensão AppIndicator no GNOME. Avahi (`avahi-daemon`) ajuda o mDNS, mas não é obrigatório.
- **macOS:** permissões de Acessibilidade (atalhos, digitar, mídia) e Rede Local, como antes.
- **macOS e Windows, digitar texto:** a área de transferência é usada para digitar e depois restaurada **só quando era texto**: uma imagem ou arquivo copiado se perde.

Quando falta uma ferramenta, o botão mostra a mensagem `instale xdotool ...` em vez de falhar sem explicar.

## MiraBox N4 Pro por sistema
| | macOS | Windows | Linux |
|---|---|---|---|
| Uso com o aparelho | testado | **não testado** | **não testado** |
| Acesso USB | Monitoramento de Entrada, se o app não conseguir abrir | nada a instalar (esperado) | regra udev `tools/99-mirabox.rules` (N4) e `tools/70-ulanzi-d200.rules` (D200): [como instalar](INSTALAR.md#linux-permissão-usb-para-o-n4-pro-e-o-d200) |
| Apagar quando o computador dorme | testado | implementado, não testado | implementado, não testado |
| Apagar com a tela bloqueada | testado | implementado, não testado | via D-Bus (`dbus-monitor` / `ScreenSaver`: KDE, GNOME, Cinnamon, MATE, XFCE) — testado no KDE Plasma Wayland (D200); demais ambientes não testados |

Apagar no repouso e no bloqueio depende do app de desktop. Ver [N4PRO.md](N4PRO.md).

## Com o computador bloqueado: apagar ou screensaver
Em Configurações > Placa e tela > **Ao bloquear o computador** você escolhe, para cada aparelho (nas placas ESP, por tamanho de tela):

| Opção | Placas ESP | N4 Pro e D200 |
|---|---|---|
| Manter a tela como está | **padrão**: a página continua na tela | não existe |
| Apagar a tela | a página sai e a tela apaga (um toque acende só o aviso "Bloqueado") | **padrão** |
| Screensaver (porta-retrato) | tela inteira | N4: a imagem é repartida pelas teclas e pela faixa, com o relógio e o "Bloqueado" nas pontas da faixa. D200: repartida pelas 13 teclas, com relógio e "Bloqueado" na janela larga |

Quem atualizar não vê diferença enquanto não mudar a opção.

**Screensaver.** Até 12 imagens (JPEG ou PNG; um GIF mostra o 1º quadro; até 25 MB cada), em rodízio de 15 s a 1 h. Relógio e data são opcionais; o aviso "Bloqueado" fica sempre. Sem imagem, vale um desenho próprio com relógio e cadeado. Há brilho próprio (40% no padrão) e "apagar depois de" (nunca no padrão). O relógio é redesenhado uma vez por minuto e, para não marcar a tela, os textos se deslocam alguns pixels a cada minuto e a imagem a cada 10 minutos. Os ajustes e as imagens vão no backup do aparelho e voltam quando se importa **substituindo** o perfil.

**Nada é executado.** Com "apagar" ou "screensaver", teclas, toques, knobs e controles deslizantes são ignorados, e nomes, ícones, avisos e medidores dos botões não são enviados ao aparelho.

### No repouso do computador
Logo abaixo, em **Ao colocar o computador em repouso**, há ajustes próprios, independentes dos do bloqueio:

| Opção | Placas ESP | N4 Pro e D200 |
|---|---|---|
| Apagar a tela | **padrão** | sempre (única opção) |
| Manter a tela como está | fica o que estava na tela quando o computador dormiu | não existe |
| Screensaver (imagem parada) | uma imagem sua (ou o aviso "Em repouso"), com brilho próprio; sem rodízio, relógio ou data | não existe |

Enquanto o computador dorme vale este ajuste, seja qual for o do bloqueio; ao acordar ainda bloqueado, volta o do bloqueio. Vale para o repouso do computador inteiro: **apagar só o monitor não conta**. Quem atualiza, ou importa um backup antigo, fica com "Apagar a tela". **Exceção:** na placa ESP com o modo autônomo ligado, enquanto ninguém escolher uma opção de repouso, vale "Continuar com o modo autônomo": como antes, a placa passa para ele e mostra o relógio.

**Limites.** Dormindo, o computador não redesenha nada, por isso a imagem é parada. Na placa ESP é ela que consulta o computador: se ele dormir antes de ela receber o aviso ou a imagem, fica o que estava (ou ela apaga pela regra da conexão que cai, abaixo). Com o modo autônomo ligado, "manter" e "screensaver" duram só alguns segundos: a placa passa para o modo autônomo. O N4 Pro e o D200 não seguram imagem sem o computador acordado (voltam à tela deles ou apagam). O repouso na placa ESP **não foi conferido** em aparelho.

**Quando o computador dorme, o programa fecha ou a conexão cai:**
- N4 e D200: ao dormir a tela apaga, como antes; ao acordar ainda bloqueado, o screensaver volta. Com o programa fechado, o aparelho volta à tela do fabricante.
- Placas ESP com o modo autônomo ligado: a placa assume como sempre (relógio e botões de casa inteligente executados por ela, **sem saber do bloqueio**). Se ela já tinha recebido o comando de apagar, continua apagada até um toque.
- Placas ESP sem o modo autônomo: com o firmware novo, a tela apaga poucos segundos depois de perder o computador (um toque acende). Com firmware antigo, a última imagem fica na tela; no repouso com "Manter a tela como está", a tela de bloqueio vai sem o relógio para não ficar uma hora parada.

**Precisa do app de desktop** (macOS, Windows ou Linux; no Linux via `dbus-monitor`, testado por um contribuidor no KDE, demais ambientes não testados). Rodando só o servidor, o bloqueio não é detectado, as opções não aparecem e os toques continuam executando as ações: se alguém pode alcançar o aparelho enquanto você está fora, desconecte-o ou feche o programa.

No modo "manter", os toques nas placas ESP também são **ignorados** com a tela bloqueada (a placa mostra a borda vermelha). Para usar a placa com o computador bloqueado, desligue "ignorar a placa com a tela do computador bloqueada".

O screensaver e o "apagar" não precisam de firmware novo; só o apagar automático ao perder o computador (acima) precisa.

Exceção, na placa de 7" (JC1060P470C): com firmware **até o da 1.10.0**, a imagem de tela cheia pelo cabo pode demorar 20 s ou mais, com a tela cinza, sobretudo com fotos. [Grave o firmware](FIRMWARE.md) da 1.11.0 ou posterior.

## Recursos da 1.12.0 por sistema
| | macOS | Windows | Linux |
|---|---|---|---|
| [Atualização pelo app](INSTALAR.md#atualizações) | conferida (servidor de teste) | conferida (servidor de teste) | só testes automáticos |
| [Acesso local por conta](../SECURITY.md#local-accounts) (como identifica) | `lsof`; segunda conta não testada em máquina real | PowerShell; segunda conta conferida antes das últimas correções | `/proc/net/tcp`; dois usuários só em contêiner |
| [Eventos para plugins](PROTOCOLO-PLUGIN.md#21-eventos-do-computador-opcionais) | só testes automáticos | não testado em máquina real | só testes automáticos; GNOME Wayland limitado |
| [Plugin do OBS](../plugins-proprios/obs.deckplugin/README.md) | conferido com OBS real | não testado | não testado |

"Conferida" = pelo autor, em 31/12/2026.

## Rodar e empacotar
- Servidor sozinho: `node/iniciar.sh` (macOS/Linux) ou `node\iniciar.cmd` (Windows); ou `cd node && npm ci && npm start`.
- App (bandeja): `cd app && npm ci && npm run dist` empacota **para o sistema em que roda** (saída em `app/dist/`). Os módulos nativos (`@napi-rs/canvas`) são
  do sistema que fez o `npm ci`, então o pacote de cada sistema é gerado nele (o CI faz isso: `.github/workflows/ci.yml`).
- Dados do app: `app.getPath('userData')` (macOS `~/Library/Application Support/Stream Deck ESP`, Windows `%APPDATA%\Stream Deck ESP`, Linux `~/.config/Stream Deck ESP`).
- Ícones: `npm run icon` gera `.icns` (só no macOS), `.ico` e `.png`; os arquivos gerados ficam versionados em `app/build/`.

## Testes
- `npm test` (máquina de desenvolvimento, no Mac): tudo.
- `npm run test:ci`: o conjunto portável (roda em macOS, Windows e Linux; força `DECK_PLATFORM=darwin` por `test/darwin.env` para conferir os comandos do macOS em qualquer máquina).
- `npm run test:platform`: a camada de sistema (atalhos, `.desktop`, scripts do PowerShell sem injeção, comandos gerados nos três sistemas).

## Estado da validação
- macOS: é onde o projeto é desenvolvido e testado; o que ainda falta confirmar em aparelho está em [APARELHOS.md](APARELHOS.md).
- Linux: servidor e testes (`test:ci`) no CI e num container Linux; empacotamento do app conferido nos dois. Em desktop real, testado por um contribuidor no **Manjaro / KDE Plasma Wayland** com um **Ulanzi D200**: app empacotado, início automático XDG (`--hidden`), tema de ícones ativo, regra udev, atalhos (`ydotool`), app em foco (`kdotool`), executar comando, bloqueio de tela via D-Bus, plugins nativos e monitor de recursos (exceto bateria, por ser desktop). Outros ambientes Linux (GNOME, X11, Hyprland, Sway) e suspensão ainda não foram testados em máquina real.
- Windows: servidor, testes (`test:ci`) e empacotamento do app passam no runner Windows do CI (o CI achou e corrigiu um bug real: o filtro de `.git` na importação de plugins só entendia `/`).
  Os scripts do PowerShell foram validados pelo parser do PowerShell, mas **atalhos, mídia, troca por app em foco e lista do Menu Iniciar ainda não foram exercitados numa máquina Windows real**: teste-os antes de confiar.

### Botões de mídia e volume (validação por sistema)
| Botão | macOS | Linux | Windows |
|---|---|---|---|
| Volume +, Volume -, Mudo | AppleScript (a tecla HID simulada é ignorada pelo macOS recente) — **validado na máquina real** | `pactl`/`wpctl` — **validado no CI e no Docker com PulseAudio real** (`test/linux-media.ts`) | `keybd_event` — o CI confere que o PowerShell aceita (`test/windows-media.ts`); **efeito não medido** |
| Play/Pausa, Próxima, Anterior | direto no Spotify/Music (AppleScript) — **validado** | `playerctl` (MPRIS) — **validado** com player falso (`test/linux/mpris_mock.py`) | `keybd_event` — aceito pelo PowerShell; efeito não medido |
| Brilho + / - | códigos de tecla 144/145 — só telas internas/Apple; **monitor externo (ex.: Mac mini) não responde** | `brightnessctl` — só com tela interna | WMI — só tela interna |
| Tocando agora (capa/título) | Spotify/Music — **validado** | `playerctl` — **validado** (capa por URL http/file) | sessões de mídia do Windows (SMTC, via PowerShell/WinRT): Spotify, navegador, Groove, VLC… — o CI confere que a API responde e o parser (acentos/emoji/capa embutida); **a leitura de uma faixa real não foi provada** (o runner não cria sessão de mídia) |
| Botão Mudo com estado | `output muted` — validado | `pactl get-sink-mute` — validado | `IAudioEndpointVolume.GetMute` — compila e responde no CI (sem placa de som: null); efeito real não medido |
| Mudo do microfone (com estado) | usa o mudo do aparelho; sem ele, zera o **volume de entrada** e restaura o anterior, só quando o zero é silêncio; senão avisa que não dá. Conferido num headset USB que ainda capta no zero (recusa); os outros dois casos só com simulação | mudo de verdade na fonte padrão (`pactl set-source-mute`, ou `wpctl`) — validado no Docker com PulseAudio real e microfone virtual (`test/linux-mic.ts`) | Core Audio, captura padrão dos papéis console e comunicação — **não validado em máquina real** |

Rodar a validação do Linux na sua máquina (precisa do Docker): `cd node && bash test/linux/rodar-docker.sh`.

**Roteiro manual para o Windows** (≈2 min, numa máquina real com som): (1) crie botões Volume +, Volume -, Mudo, Play/Pausa, Próxima e Anterior; (2) com música tocando em qualquer player, toque em cada um na página e confira o efeito; (3) crie um botão "Tocando agora" (grupo Informações) com música tocando no Spotify/navegador: deve mostrar capa, título e artista (a capa pode demorar uma faixa); (4) toque no botão Mudo e confira a bolinha vermelha. Se algum não responder, anote qual e a versão do Windows.

