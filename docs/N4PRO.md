# MiraBox N4 Pro

*[English](en/N4PRO.md)*

> **Experimental.** Testado só no macOS, num único N4 Pro. Windows e Linux ainda não foram testados com o aparelho.

Suporte ao N4 Pro (USB `5548:1021`; `1023` e `1008` também são reconhecidos, sem teste): o servidor fala direto com o aparelho pelo cabo, sem o programa oficial. É uma implementação independente, sem relação com a MiraBox. O ESP e o N4 podem funcionar juntos, cada um com as suas páginas e perfis.

**Carrossel:** uma tecla ou um trecho da faixa pode alternar entre vários widgets, monitores ou plugins; na faixa não há "segurar" ([guia](CARROSSEL.md)).

## Antes de usar
- Use o pacote das Releases a partir da v1.4.0, ou [compile o app](INSTALAR.md#mirabox-n4-pro).
- Feche por completo o programa oficial (Stream Dock) e desligue o início automático dele: os dois não podem usar o aparelho ao mesmo tempo.
- macOS: se o app não conseguir abrir o aparelho, confira Ajustes > Privacidade e Segurança > Monitoramento de Entrada.
- Linux: instale a regra `tools/99-mirabox.rules` (instruções dentro do arquivo; cobre `5548:1021`, `1023` e `1008`).
- Rodando do repositório sem o app, com `DECK_NOMDNS` ou `DECK_DRYRUN` ligado, use também `DECK_HID=1`.

## Controles
| Controle | O que faz |
|---|---|
| 10 teclas | como os botões da placa; sem ação de segurar, a tecla age já no aperto; com ela, age ao soltar, e segurar (cerca de meio segundo) executa a ação de segurar |
| 4 knobs | girar, apertar e segurar têm ações próprias, por página; cada knob tem um LED |
| Faixa touch (4 trechos) | vazio mostra o estado do knob de baixo e tocar nele vale como apertar o knob; com ação, vira um botão (só toque, sem segurar) |
| Deslizar na faixa | sem ação: próxima página (para a esquerda) ou anterior (para a direita) |

- **Girar** um knob pode ser: volume do sistema ou de um app, brilho da tela do computador, linha do tempo (passos de tecla), uma ação para cada lado (com outras opcionais para quando o knob está apertado), trocar de página, brilho do N4 ou um plugin com ação de knob.
- **Primeira página** de um N4 novo: knob 1 = volume (apertar = mudo), knob 2 = brilho do N4, knob 4 = trocar de página (apertar = início). As outras páginas começam com os knobs vazios; deslizar na faixa continua trocando de página.
- LED do knob: na cor escolhida (ciano se automática), vermelho quando o que ele controla está em alerta (mudo), apagado se o knob não tem ação.
- Com as telas apagadas, o primeiro toque, giro ou aperto só acorda o aparelho.
- Segurar um knob (e girar apertado) depende de o aparelho avisar quando o knob é solto; sem esse aviso, vale como um toque. Ainda a conferir no aparelho.

Os knobs também podem [executar um comando](COMANDOS.md) ao girar (`%d` = passos girados).

## Página de configuração
Escolha **N4 Pro** no alto ([quando o seletor aparece](INSTALAR.md#seletor-de-aparelhos)). Arraste uma ação para uma tecla, um trecho, um knob ou uma seta de deslizar; a lista mostra só o que o controle selecionado aceita ("Ver todas" desfaz o filtro). Solta no knob, a ação que gira vai para o giro e as outras para o aperto. Dá para arrastar uma imagem para uma tecla, um trecho ou um knob.

Páginas, subpastas, barra fixa (a linha de baixo, 5 teclas), perfis, backup e vínculo de apps funcionam como na placa, separados dos dela. Não há juntar botões, modo autônomo nem pareamento. Em **Configurações > Aparelho e tela** ficam: ligar ou desligar o uso do N4, brilho das telas (padrão 80%) e dos LEDs (60%), apagar a tela após um tempo sem uso (10 minutos; pode ser "nunca"), fonte do título e barra fixa.

## Fundo (imagem, GIF ou vídeo)
A partir da v1.5.0.
Em **Configurações > Aparelho e tela > Fundo**: escolha **Esta página** ou **Todas as páginas**, a área (**Teclas e faixa** ou **Só a faixa**) e o arquivo.

- Usa a camada de fundo do próprio N4: uma imagem só (800×480) atrás das teclas e da faixa, só na memória dele (some ao fechar o app). Os ícones vão com transparência por cima.
- GIF e vídeo animam o fundo inteiro (até ~12 quadros/s); só o fundo é reenviado, os ícones ficam.
- O vídeo é convertido em quadros pela própria página, sem som, até 20 s (não precisa de ffmpeg). Antes de aplicar, a janela **Recortar para caber** deixa arrastar e ampliar a moldura na proporção da tela (800×480, ou 800×134 só na faixa) e, no vídeo, escolher o trecho (até 20 s). Cancelar não aplica nada. Use MP4 (H.264) ou WebM; ProRes e AVI não são aceitos. WebP animado e APNG são convertidos quando o navegador consegue; HEIC precisa virar JPEG ou PNG (o Safari converte sozinho).
- **Limites:** GIF até **10 MB**, 2048×2048 pixels, 600 quadros e 100 milhões de pixels somando todos os quadros (ex.: 480×480 com 430 quadros); o arquivo de vídeo escolhido até **100 MB** (só o trecho convertido, até 20 s, é enviado). Arquivo maior é recusado com o limite na mensagem. Um GIF acima disso salvo antes desta versão não é apagado: continua animado se couber nas dimensões, quadros e pixels (até 25 MB) e, se não couber, aparece parado. Os mesmos limites de GIF valem para os botões.
- Uma página pode ter o fundo dela, usar o de todas ou ficar sem fundo. Com um fundo (imagem, GIF ou vídeo), nenhuma tecla é tingida: o fundo aparece puro; nomes, widgets e knobs ficam sem placa, legíveis pelo contorno e pela sombra. Em **Cartões e tarjas sobre o fundo** dá para voltar uma placa neutra (25, 50 ou 75%). Os avisos passageiros mantêm a placa. No N4 não há fundo por botão (nas placas ESP e no D200 há: [fundo por botão](TELA-GRANDE.md#fundo-por-botão)). Numa imagem enviada vale a transparência do arquivo, e o cartão liso dos ícones baixados some; sem fundo, o visual é o de sempre. Fotos opacas e ícones de plugin com fundo próprio continuam opacos.
- A moldura do aparelho esconde o que fica entre as teclas.

Nas placas ESP o mesmo bloco aceita imagem, que aparece dentro dos botões (um GIF mostra o primeiro quadro). Não exige gravar firmware; os vãos e a barra de status continuam escuros.

## Resposta e mensagens
Quando o computador vai dormir ou a tela é bloqueada, o app de desktop apaga o N4 e reconecta quando ele estiver acordado e desbloqueado (rodando o servidor direto, não). No repouso o N4 sempre apaga: ele não segura imagem sem o computador, então não há screensaver no repouso (ver [repouso](PLATAFORMAS.md#no-repouso-do-computador)). No bloqueio dá para trocar o apagar por um [screensaver](PLATAFORMAS.md#com-o-computador-bloqueado-apagar-ou-screensaver). No Linux, o bloqueio depende do `dbus-monitor` e da interface D-Bus `ScreenSaver` da sessão.

Uma tecla sem ação de segurar age já no aperto; com ela, age ao soltar. As telas só mostram mensagem quando uma ação dá errado; girar um knob de volume ou brilho mostra o nível.

## Plugins
Num knob só entram ações de plugin declaradas para knob (`"controllers": ["Encoder"]`); em teclas, trechos e deslizar, as de tecla. Um plugin do Ulanzi adaptado antes do suporte a knobs precisa ter o SDK atualizado (`node sdk/adaptar-plugin.mjs "<pasta>" --atualizar`, ver [PROTOCOLO-PLUGIN.md](PROTOCOLO-PLUGIN.md)).

## Testar sem o aparelho
```bash
cd node
DECK_DATA=$(mktemp -d) DECK_PORT=8899 DECK_NOMDNS=1 DECK_DRYRUN=1 DECK_NOPLUGINS=1 DECK_N4=mock node src/main.ts
```

## Conferir no aparelho
Com o programa oficial fechado:
1. Posição e orientação da imagem em cada tecla e trecho.
2. Toque curto e longo nas teclas; toque nos trechos; deslizar nos dois sentidos.
3. Cada knob: girar nos dois sentidos, apertar, segurar, cor do LED.
4. Dez minutos parado (a tela continua respondendo), depois apagar e acordar.
5. Desconectar e reconectar o cabo; suspender e acordar o computador.

Se a tela travar, desconecte e conecte o cabo. Não atualize o firmware por causa disto.

## Referências
O código é próprio, escrito em TypeScript; nenhum trecho dos projetos abaixo foi copiado. Eles foram consultados para entender o protocolo USB, junto com testes no aparelho e a observação do programa oficial. Obrigado aos autores.

| Projeto | Licença | Consultado para |
|---|---|---|
| [MiraboxSpace/StreamDock-Device-SDK](https://github.com/MiraboxSpace/StreamDock-Device-SDK) | MIT | SDK do fabricante: comandos, teclas, knobs e faixa |
| [MiraboxSpace/companion-surface-mirabox-stream-dock](https://github.com/MiraboxSpace/companion-surface-mirabox-stream-dock) | MIT | superfície para o Companion |
| [bitfocus/companion-surface-mirabox-stream-dock](https://github.com/bitfocus/companion-surface-mirabox-stream-dock) | MIT | TypeScript com node-hid |
| [lukasMega/DeckBridge](https://github.com/lukasMega/DeckBridge) | MIT | medições no modelo AKP05E |
| [breakstring/agent-deck](https://github.com/breakstring/agent-deck) | MIT | relatos de teste num N4 Pro |
| [hip808/mirabox-ableton](https://github.com/hip808/mirabox-ableton) | MIT | eventos de entrada |
| [agentkyo/freedock](https://github.com/agentkyo/freedock) | MIT | protocolo |
| [acarist/n4bar](https://github.com/acarist/n4bar) | MIT | uso do N4 no macOS |
| [sejtam-dev/AKP05E-Open-Firmware](https://github.com/sejtam-dev/AKP05E-Open-Firmware) | Apache-2.0 | comportamento do aparelho |
| [4ndv/mirajazz](https://github.com/4ndv/mirajazz) | MPL-2.0 | camada de transporte |
| [ambiso/mirajazz](https://github.com/ambiso/mirajazz) | MPL-2.0 | camada de transporte |
| [truelecter/n4ctl](https://github.com/truelecter/n4ctl) | MPL-2.0 | protocolo |
| [ambiso/opendeck-akp05](https://github.com/ambiso/opendeck-akp05) | GPL-3.0 | identificadores e eventos dos modelos N4 |
| [zeccola/ajazz-akp05](https://github.com/zeccola/ajazz-akp05) | GPL-3.0 | protocolo do AKP05 |
| [penguinwokrs/OpenDeck](https://github.com/penguinwokrs/OpenDeck) | GPL-3.0 | protocolo |
