# Aparelhos: medidas, o que cabe e armadilhas

*[English](en/DEVICES.md)*

**Consulte antes de criar um recurso, um widget ou um plugin.** Os números abaixo vêm do código (`node/src/settings.ts`, `layout.ts`, `background.ts`, `anim.ts`, `gif-decode.ts`, os drivers e o firmware). O que depende de aparelho e **não foi medido nem conferido** está marcado com **(não medido)**.

## Visão geral

| | ES3C28P (ESP32-S3) | JC1060P470C (ESP32-P4) | MiraBox N4 Pro | Ulanzi D200 / D200H |
|---|---|---|---|---|
| Tela | 320x240 (2,8") | 1024x600 (7") | 10 teclas + faixa de toque | 13 teclas + janela larga |
| ppi usado no cálculo | 143 | 170 | 160 **(não medido)** | 220 **(não medido)** |
| Quem desenha | servidor manda a imagem de cada botão; a placa desenha a faixa do nome e alguns widgets | igual à S3 | o servidor desenha tudo na imagem | o servidor desenha tudo na imagem |
| Entrada | toque na tela | toque na tela | teclas, faixa de toque, 4 knobs | teclas físicas |

## Resolução de cada área
As tabelas saem do código do servidor (`node test/devices-doc.ts --write`); um teste falha se ficarem desatualizadas. Botão sem título usa a área inteira.

<!-- medidas:inicio (gerado por node/test/devices-doc.ts) -->

### ES3C28P (ESP32-S3), 320x240

Grades: 2 a 4 colunas x 2 a 4 linhas; fonte do título de 10 a 16 px. "Faixa · livre" = altura da faixa do título e área que sobra para o desenho.

| Grade | Botão | L/A | Faixa · livre (fonte 12) | Fonte 10 | Fonte 16 | Altura sem barra de status |
| --- | --- | --- | --- | --- | --- | --- |
| 2x2 | 152x96 | 1,58 | 32 · 152x64 | 26 · 152x70 | 42 · 152x54 | 112 |
| 2x3 | 152x62 | 2,45 | 16 · 152x46 | 26 · 152x36 | 21 · 152x41 | 72 |
| 2x4 | 152x45 | 3,38 | 16 · 152x29 | 13 · 152x32 | 21 · 152x24 | 53 |
| 3x2 | 99x96 | 1,03 | 32 · 99x64 | 26 · 99x70 | 42 · 99x54 | 112 |
| 3x3 | 99x62 | 1,60 | 16 · 99x46 | 26 · 99x36 | 21 · 99x41 | 72 |
| 3x4 | 99x45 | 2,20 | 16 · 99x29 | 13 · 99x32 | 21 · 99x24 | 53 |
| 4x2 | 73x96 | 0,76 | 32 · 73x64 | 26 · 73x70 | 42 · 73x54 | 112 |
| 4x3 | 73x62 | 1,18 | 16 · 73x46 | 26 · 73x36 | 21 · 73x41 | 72 |
| 4x4 | 73x45 | 1,62 | 16 · 73x29 | 13 · 73x32 | 21 · 73x24 | 53 |

**Botões juntados.** A largura depende só das colunas da grade e de quantas são juntadas; a altura, só das linhas. Um botão `c` x `r` mede a largura de `c` pela altura de `r`.

| Largura: colunas da grade | 1 | 2 | 3 | 4 |
| --- | --- | --- | --- | --- |
| 2 | 152 | 310 |  |  |
| 3 | 99 | 204 | 309 |  |
| 4 | 73 | 152 | 231 | 310 |

| Altura: linhas da grade | 1 | 2 | 3 | 4 |
| --- | --- | --- | --- | --- |
| 2 | 96 | 198 |  |  |
| 3 | 62 | 130 | 198 |  |
| 4 | 45 | 96 | 147 | 198 |

### JC1060P470C (ESP32-P4), 1024x600

Grades: 2 a 8 colunas x 2 a 6 linhas; fonte do título de 10 a 19 px. "Faixa · livre" = altura da faixa do título e área que sobra para o desenho.

| Grade | Botão | L/A | Faixa · livre (fonte 12) | Fonte 10 | Fonte 19 | Altura sem barra de status |
| --- | --- | --- | --- | --- | --- | --- |
| 2x2 | 504x276 | 1,83 | 32 · 504x244 | 26 · 504x250 | 48 · 504x228 | 292 |
| 2x3 | 504x182 | 2,77 | 32 · 504x150 | 26 · 504x156 | 48 · 504x134 | 192 |
| 2x4 | 504x135 | 3,73 | 32 · 504x103 | 26 · 504x109 | 48 · 504x87 | 143 |
| 2x5 | 504x107 | 4,71 | 32 · 504x75 | 26 · 504x81 | 48 · 504x59 | 113 |
| 2x6 | 504x88 | 5,73 | 32 · 504x56 | 26 · 504x62 | 48 · 504x40 | 93 |
| 3x2 | 334x276 | 1,21 | 32 · 334x244 | 26 · 334x250 | 48 · 334x228 | 292 |
| 3x3 | 334x182 | 1,84 | 32 · 334x150 | 26 · 334x156 | 48 · 334x134 | 192 |
| 3x4 | 334x135 | 2,47 | 32 · 334x103 | 26 · 334x109 | 48 · 334x87 | 143 |
| 3x5 | 334x107 | 3,12 | 32 · 334x75 | 26 · 334x81 | 48 · 334x59 | 113 |
| 3x6 | 334x88 | 3,80 | 32 · 334x56 | 26 · 334x62 | 48 · 334x40 | 93 |
| 4x2 | 249x276 | 0,90 | 32 · 249x244 | 26 · 249x250 | 48 · 249x228 | 292 |
| 4x3 | 249x182 | 1,37 | 32 · 249x150 | 26 · 249x156 | 48 · 249x134 | 192 |
| 4x4 | 249x135 | 1,84 | 32 · 249x103 | 26 · 249x109 | 48 · 249x87 | 143 |
| 4x5 | 249x107 | 2,33 | 32 · 249x75 | 26 · 249x81 | 48 · 249x59 | 113 |
| 4x6 | 249x88 | 2,83 | 32 · 249x56 | 26 · 249x62 | 48 · 249x40 | 93 |
| 5x2 | 198x276 | 0,72 | 32 · 198x244 | 26 · 198x250 | 48 · 198x228 | 292 |
| 5x3 | 198x182 | 1,09 | 32 · 198x150 | 26 · 198x156 | 48 · 198x134 | 192 |
| 5x4 | 198x135 | 1,47 | 32 · 198x103 | 26 · 198x109 | 48 · 198x87 | 143 |
| 5x5 | 198x107 | 1,85 | 32 · 198x75 | 26 · 198x81 | 48 · 198x59 | 113 |
| 5x6 | 198x88 | 2,25 | 32 · 198x56 | 26 · 198x62 | 48 · 198x40 | 93 |
| 6x2 | 164x276 | 0,59 | 32 · 164x244 | 26 · 164x250 | 48 · 164x228 | 292 |
| 6x3 | 164x182 | 0,90 | 32 · 164x150 | 26 · 164x156 | 48 · 164x134 | 192 |
| 6x4 | 164x135 | 1,21 | 32 · 164x103 | 26 · 164x109 | 48 · 164x87 | 143 |
| 6x5 | 164x107 | 1,53 | 32 · 164x75 | 26 · 164x81 | 48 · 164x59 | 113 |
| 6x6 | 164x88 | 1,86 | 32 · 164x56 | 26 · 164x62 | 48 · 164x40 | 93 |
| 7x2 | 139x276 | 0,50 | 32 · 139x244 | 26 · 139x250 | 48 · 139x228 | 292 |
| 7x3 | 139x182 | 0,76 | 32 · 139x150 | 26 · 139x156 | 48 · 139x134 | 192 |
| 7x4 | 139x135 | 1,03 | 32 · 139x103 | 26 · 139x109 | 48 · 139x87 | 143 |
| 7x5 | 139x107 | 1,30 | 32 · 139x75 | 26 · 139x81 | 48 · 139x59 | 113 |
| 7x6 | 139x88 | 1,58 | 32 · 139x56 | 26 · 139x62 | 48 · 139x40 | 93 |
| 8x2 | 121x276 | 0,44 | 32 · 121x244 | 26 · 121x250 | 48 · 121x228 | 292 |
| 8x3 | 121x182 | 0,66 | 32 · 121x150 | 26 · 121x156 | 48 · 121x134 | 192 |
| 8x4 | 121x135 | 0,90 | 32 · 121x103 | 26 · 121x109 | 48 · 121x87 | 143 |
| 8x5 | 121x107 | 1,13 | 32 · 121x75 | 26 · 121x81 | 48 · 121x59 | 113 |
| 8x6 | 121x88 | 1,38 | 32 · 121x56 | 26 · 121x62 | 48 · 121x40 | 93 |

**Botões juntados.** A largura depende só das colunas da grade e de quantas são juntadas; a altura, só das linhas. Um botão `c` x `r` mede a largura de `c` pela altura de `r`.

| Largura: colunas da grade | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2 | 504 | 1014 |  |  |  |  |  |  |
| 3 | 334 | 674 | 1014 |  |  |  |  |  |
| 4 | 249 | 504 | 759 | 1014 |  |  |  |  |
| 5 | 198 | 402 | 606 | 810 | 1014 |  |  |  |
| 6 | 164 | 334 | 504 | 674 | 844 | 1014 |  |  |
| 7 | 139 | 284 | 429 | 574 | 719 | 864 | 1009 |  |
| 8 | 121 | 248 | 375 | 502 | 629 | 756 | 883 | 1010 |

| Altura: linhas da grade | 1 | 2 | 3 | 4 | 5 | 6 |
| --- | --- | --- | --- | --- | --- | --- |
| 2 | 276 | 558 |  |  |  |  |
| 3 | 182 | 370 | 558 |  |  |  |
| 4 | 135 | 276 | 417 | 558 |  |  |
| 5 | 107 | 220 | 333 | 446 | 559 |  |
| 6 | 88 | 182 | 276 | 370 | 464 | 558 |

### MiraBox N4 Pro

| Área | Quantidade | Resolução | L/A |
| --- | --- | --- | --- |
| Tecla | 10 (5x2) | 112x112 | 1,00 |
| Trecho (botão) da faixa de toque | 4 | 176x112 | 1,57 |
| Faixa inteira (fundo "Só a faixa") | 1 | 800x134 | 5,97 |
| Tela inteira (fundo "Teclas e faixa") | 1 | 800x480 | 1,67 |
| Knob | 4 | sem tela |  |

No fundo, as teclas ficam em x = 16 + 164·coluna, y = 17 + 165·linha; a faixa visível começa em y = 346, com os trechos em x = 10 + 200·i, y = 361. O estado do knob é desenhado no trecho acima dele (quando o trecho está vazio).

### Ulanzi D200 / D200H

| Área | Quantidade | Resolução | L/A |
| --- | --- | --- | --- |
| Tecla | 13 | 196x196 | 1,00 |
| Botão duplo (janela larga) | 1 | 458x196 | 2,34 |

### Título no N4 e no D200

| Aparelho | Fonte | Faixa | Livre na tecla | Livre no trecho / janela larga | Linhas |
| --- | --- | --- | --- | --- | --- |
| N4 | 10 | 26 | 112x86 | 176x86 | 2 |
| N4 | 14 | 36 | 112x76 | 176x76 | 2 |
| N4 | 24 | 62 | 112x50 | 176x50 | 2 |
| D200 | 16 | 42 | 196x154 | 458x154 | 2 |
| D200 | 24 | 62 | 196x134 | 458x134 | 2 |
| D200 | 36 | 90 | 196x106 | 458x106 | 2 |

### Quanto texto cabe por linha (fonte preferida)

| Área | Fonte | Largura útil | Letras "a" / "M" | Linhas |
| --- | --- | --- | --- | --- |
| S3 4x2 | 12 | 66 px | 9 / 6 | 2 |
| S3 4x4 | 12 | 66 px | 9 / 6 | 1 |
| P4 4x2 | 12 | 242 px | 34 / 22 | 2 |
| P4 8x6 | 12 | 114 px | 16 / 10 | 2 |
| N4 tecla | 14 | 105 px | 13 / 8 | 2 |
| N4 trecho | 14 | 169 px | 21 / 13 | 2 |
| D200 tecla | 24 | 189 px | 13 / 8 | 2 |
| D200 botão duplo | 24 | 451 px | 32 / 19 | 2 |

Vão entre botões nas ESP: 6 px. Barra de status: 36 px no topo.

<!-- medidas:fim -->

- ESP: a grade é escolhida na página de configuração (S3: 2 a 4 colunas e linhas; P4: 2 a 8 colunas, 2 a 6 linhas). Há 36 px de faixa de status no topo (5 px sem ela), margem de 5 px e vão de 6 px entre botões. Botão juntado de `c` colunas: `c*largura + (c-1)*6` (altura igual).
- N4 e D200 têm grade fixa e não juntam botões.
- **Barra fixa:** na ESP é uma linha ou coluna da própria grade (mesmas medidas); no N4 é a linha de baixo (5 teclas); no D200 é a linha de baixo (inteira ou só as 3 teclas), a de cima ou a coluna esquerda.
- **D200:** é um painel único atrás de janelas; a área visível de cada janela no D200H **(não medido)**. A janela larga de 458x196 vem de projetos da comunidade (há quem use 392x196) **(não medido por nós além de aparecer no D200H)**.
- A moldura do N4 esconde o que fica entre as janelas (posições medidas numa foto do aparelho).

## Texto: fonte e quanto cabe
A fonte é Montserrat (a mesma no servidor e na placa). O título usa a fonte preferida e desce até 10 px para caber; se nem assim, corta com `...`. Quanto cabe em cada área está nas tabelas acima. Na ESP, uma fonte menor pode dar uma faixa **mais alta**, porque passam a caber 2 linhas.

- O menor texto aceito pelo código é **10 px**: cerca de 1,8 mm na S3, 1,5 mm na P4, 1,6 mm no N4 e 1,2 mm no D200, pelos ppi acima. **A legibilidade no aparelho não foi medida**; no D200, prefira 16 px ou mais.
- Fonte maior ou grade mais densa reduz as linhas (2 só quando sobram ao menos 36 px para o ícone).

Cada botão pode ter **cor** e **tamanho** de título próprios (Pequeno, Normal, Grande, Muito grande: a fonte e a faixa são escaladas a partir da fonte da grade, com a faixa limitada a 60% da altura; o que não couber perde linhas). Vale na ESP, no N4, no D200 e na prévia. Na ESP o título com cor ou tamanho próprios vai desenhado na imagem (sem gravar firmware). Não se aplica aos textos que a própria placa desenha no modo autônomo (bateria, brilho) nem ao nome dos knobs do N4; saída de comando com várias linhas usa a cor, não o tamanho.

## Regras para quem desenha (recurso, widget, plugin)
1. **Nunca assuma quadrado nem um tamanho fixo.** As proporções de um botão simples vão de 0,44 (P4 8x2) a 5,73 (P4 2x6), e juntando botões vão além. Teste ao menos 73x45, 73x96, 112x112, 176x112, 121x88, 121x276, 196x196, 458x196 e 504x88.
2. **Meça o texto** (`measureText` no canvas, `textWidth` em `fit.ts`) e encolha ou mude o arranjo. Não calcule só pela altura: "99.9 MB/s" com fonte proporcional à altura não cabe em meia faixa do N4. No monitor de rede, o arranjo lado a lado só vale com largura >= 2x a altura; abaixo disso, download em cima e upload embaixo.
3. **Conte a faixa do título.** Com título **em cima**, o servidor desenha os widgets na área que sobra. Com título **embaixo** (padrão), a faixa cobre a parte de baixo do desenho: deixe margem ali.
4. **Ícone de plugin:** mantém a proporção, centrado na área livre; sem título usa o botão todo. Vale para imagem parada e para GIF na ESP e no N4.
5. **Símbolos:** a fonte da placa não tem todos os caracteres. Texto vindo de plugin passa por `sanitizeGlyphs` (setas viram `<`, `>`, `^`, `v`); para setas em imagem, desenhe vetores.

## Toque, teclas e gestos

| | Tocar | Segurar | Deslizar |
|---|---|---|---|
| ESP (S3 e P4) | toque curto, age ao soltar | cerca de 400 ms (padrão da LVGL, **não medido**) | horizontal, a partir de 50 px (padrão da LVGL): troca de página |
| N4 tecla | sem "segurar" age já no aperto; com ele, ao soltar | 600 ms | não se aplica |
| N4 faixa de toque | toque | **não existe** | esquerda/direita: troca de página (ou ação) |
| D200 | tecla física | 600 ms | não existe |

- ESP: no modo autônomo, segurar vale como tocar e deslizar não faz nada. Arrastar um controle deslizante não troca de página. Se a fila de toques enche (rede parada), o botão pisca em vermelho.
- ESP: o toque simulado pela serial (`T x,y`) não serve para testar o segurar; confira com o dedo.
- N4: girar e segurar um knob dependem de o aparelho avisar quando ele é solto **(não confirmado no aparelho)**.
- D200: não há knobs, deslizar, controles deslizantes nem botões juntados.

## Imagens, GIF e animação

| | ESP | N4 | D200 |
|---|---|---|---|
| Formato enviado | RGB565 (deflate) | JPEG até 9000 bytes; PNG com transparência até 28000 | PNG (ou JPEG se grande), em ZIP |
| GIF no botão | anima | anima | anima, com limites (até 4 teclas) |
| Limites de animação | 8 botões por página, 32 quadros, 480 KB por botão, 3 MB por página, atraso mínimo 70 ms (sobe conforme a área: S3 1,0 Mpx/s, P4 6,0 Mpx/s) | 64 quadros, atraso mínimo 100 ms, até 3 quadros por volta de 90 ms (~30 quadros/s somando as telas) | 4 teclas, 20 quadros, atraso mínimo 250 ms, ~14 KB por quadro; para no toque, bloqueio e repouso |
| Fundo de página | imagem parada dentro dos botões (GIF/vídeo: 1º quadro) | imagem, GIF ou vídeo (até 20 s, ~12 quadros/s) | não tem |

- **GIF enviado:** até 10 MB, 2048x2048, 600 quadros e 100 milhões de pixels somando os quadros. Vídeo de fundo: arquivo até 100 MB.
- **Imagem parada e animação seguem caminhos diferentes no código** (`render.ts` e `anim.ts` na ESP; `n4/runtime.ts` no N4). Ao mudar o enquadramento de um, mude o outro e teste os dois.
- **N4:** a imagem vai girada 180° (o servidor cuida disso); o JPEG perde qualidade até caber no limite, então evite ruído e degradês finos.
- **D200H:** deixou a tecla ou a janela larga **vazia quando recebia uma imagem com nome repetido**; o servidor dá um nome novo a cada envio (visto no aparelho). Não reaproveite nomes.
- **D200:** a imagem precisa ter o tamanho exato (menor vira um quadrado de cor sólida, relato da comunidade, **não medido**).

## O que foi e o que não foi conferido em aparelho (estado na 1.12.0)
- **ES3C28P:** tela, toque e Wi-Fi conferidos em versões anteriores; as correções da 1.7.1 em diante compilam, mas **não foram testadas** nela.
- **JC1060P470C:** testada; bateria não identificada (o monitor de bateria da placa não funciona).
- **N4 Pro:** testado só no macOS.
- **D200H / D200:** D200H testado no macOS; D200 testado por um colaborador no Linux (Manjaro / KDE Plasma Wayland): regra udev, 13 teclas, janela larga (458×196), barra fixa (embaixo — linha inteira e só as 3 teclas), carrossel, plugins nativos, bloqueio de tela via D-Bus e ações no Wayland (`ydotool`, `kdotool`). Suspensão, uso prolongado, Windows e outros ambientes Linux **não testados** no aparelho.
- **Correções da 1.7.2:** passam nos testes automáticos; em aparelho, o autor confirmou a digitação de texto com acentos (macOS). As demais não foram conferidas uma a uma.
- **Novidades da 1.8.0**, conferidas pelo autor em 30/12/2026, no macOS, na JC1060P470C, no N4 Pro e no D200H: disco, rede e geral no monitor de recursos, carrossel com essas leituras e ícones de plugin em botões largos sem esticar (janela larga do D200H, faixa do N4 Pro e botões juntados da placa de 7").
- **Novidade da 1.9.0** (o seletor mostra só os aparelhos ligados ou com algo montado): o autor conferiu no macOS, com as três configurações existentes, inclusive desligando e religando o D200H. Os casos de quem tem um aparelho só, ou nenhum, passam nos testes automáticos, mas **não foram conferidos em aparelho**.
- **Novidades da 1.10.0**, conferidas pelo autor em 30/12/2026, no macOS, na JC1060P470C, no N4 Pro e no D200H: abrir arquivo ou pasta, cronômetro, contagem regressiva, "Alternar" com aparência por passo, copiar botões e o mudo do som. O mudo do **microfone** foi conferido só no caso em que o macOS não consegue silenciar (headset G435). Os outros dois casos, a tecla Windows/Super e tudo isso no Windows e no Linux passam só em testes automáticos.
- **Screensaver ao bloquear** (1.11.0), conferido pelo autor em 30/12/2026, no macOS, com o bloqueio real do sistema, na JC1060P470C, no N4 Pro e no D200H. Na JC1060P470C ele precisa da correção de firmware abaixo. Suspensão, "apagar depois de", uso de muitas horas, a ES3C28P, Windows e Linux **não foram conferidos** em aparelho.
- **Correção de firmware** (1.11.0): as placas ESP podiam abandonar pelo cabo USB uma imagem grande (na JC1060P470C o screensaver ficava em uma tela cinza por cerca de 20 s ou mais). Com o firmware corrigido, uma foto de tela cheia chegou em menos de 1 s. Conferido na JC1060P470C; na ES3C28P só compila.
- **Correções da 1.11.1** (de um colaborador, testadas por ele num D200 no Linux): o relógio do aparelho não cobre mais a janela larga ao tocar nela, e os comandos de mídia no Linux vão para o player que está tocando. No D200H e nos demais sistemas, só testes automáticos.
- **1.12.0**, conferida pelo autor em 31/12/2026, no macOS: o roteiro de teste da versão na JC1060P470C, no N4 Pro e no D200H, com o OBS real (inclui o GIF animado no D200H); a atualização pelo app no Mac e no Windows, com um servidor de releases de teste, e no Mac também a partir da Release de verdade; a proteção de acesso no Windows com uma segunda conta, antes das últimas correções. **Não conferidos:** eventos para plugins com bloqueio e suspensão reais (e no Windows), Linux de mesa, ES3C28P, atualização a partir de uma Release de verdade no Windows e no Linux, e as correções feitas depois da auditoria (no Windows e em placa, inclusive a troca de coleção de cenas no OBS).
- **Depois da 1.12.0** (versão 1.13.0), conferido pelo autor em 31/12/2026, no macOS e **só no MiraBox N4 Pro**: os plugins Soundboard, GitHub, Docker e portas e Painel do Claude Code (com os hooks instalados de verdade) e a busca de cidade do Clima, que podia falhar com "fetch failed". **Não conferidos:** esses itens no D200H, nas placas ESP32, no Windows e no Linux (só testes automáticos, no CI e no Docker); a Casa Inteligente com aparelhos; e as telas de configuração novas, ainda não vistas pelo autor num aparelho ou no app.
- **Plugins:** o Projetor JMGO (num projetor real) e o Tocador Remoto (com uma conta Spotify Premium real) foram conferidos pelo autor em 30/12/2026, no macOS. A Casa Inteligente **não foi testada** com conta nem aparelhos reais: passa só nos testes automáticos.
- **Ainda sem conferir:** nível e carga da bateria no monitor (o computador usado não tem bateria, então só aparece `--`), ícones de plugin animados, a ES3C28P, Windows e Linux (no Linux, só o teste do colaborador acima, antes dos ajustes finais).

Mais detalhes: [N4PRO.md](N4PRO.md) · [D200.md](D200.md) · [hardware/ES3C28P.md](hardware/ES3C28P.md) · [hardware/JC1060P470.md](hardware/JC1060P470.md) · [CRIAR-PLUGIN.md](CRIAR-PLUGIN.md) · [ADAPTAR-PLACA.md](ADAPTAR-PLACA.md)
