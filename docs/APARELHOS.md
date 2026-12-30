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

## Áreas em pixels
"Faixa" é a altura reservada ao título (a padrão, com a fonte preferida); "livre" é o que sobra para o desenho quando há título. Botão sem título usa a área inteira.

| Aparelho e área | Tamanho | Proporção (L/A) | Faixa | Livre |
|---|---|---|---|---|
| S3, grade 4x2 (padrão) | 73x96 | 0,76 | 32 | 73x64 |
| S3, grade 4x4 (a mais densa) | 73x45 | 1,62 | 16 | 73x29 |
| S3, grade 2x2, ou 2 botões juntados em 4x2 | 152x96 | 1,58 | 32 | 152x64 |
| S3, 2x2 botões juntados em 4x2 | 152x198 | 0,77 | 32 | 152x166 |
| P4, grade 4x2 (padrão) | 249x276 | 0,90 | 32 | 249x244 |
| P4, grade 8x6 (a mais densa) | 121x88 | 1,38 | 32 | 121x56 |
| P4, 2x2 botões juntados em 4x2 | 504x558 | 0,90 | 32 | 504x526 |
| N4, tecla | 112x112 | 1,00 | 36 | 112x76 |
| N4, trecho da faixa de toque | 176x112 | 1,57 | 36 | 176x76 |
| D200, tecla | 196x196 | 1,00 | 62 | 196x134 |
| D200, janela larga | 458x196 | 2,34 | 62 | 458x134 |

- ESP: a grade é escolhida na página de configuração (S3: 2 a 4 colunas e linhas; P4: 2 a 8 colunas, 2 a 6 linhas). Há 36 px de faixa de status no topo (5 px sem ela), margem de 5 px e vão de 6 px entre botões. Botão juntado de `c` colunas: `c*largura + (c-1)*6` (altura igual).
- N4 e D200 têm grade fixa e não juntam botões.
- **Barra fixa:** na ESP é uma linha ou coluna da própria grade (mesmas medidas); no N4 é a linha de baixo (5 teclas); no D200 é a linha de baixo (inteira ou só as 3 teclas), a de cima ou a coluna esquerda.
- **N4, fundo:** tela de 800x480. Teclas em x = 16 + 164·coluna, y = 17 + 165·linha; a faixa visível começa em y = 346, com trechos em x = 10 + 200·i, y = 361. A moldura esconde o que fica entre as janelas (posições medidas numa foto do aparelho).
- **D200:** é um painel único atrás de janelas; a área visível de cada janela no D200H **(não medido)**. A janela larga de 458x196 vem de projetos da comunidade (há quem use 392x196) **(não medido por nós além de aparecer no D200H)**.

## Texto: fonte e quanto cabe
A fonte é Montserrat (a mesma no servidor e na placa). O título usa a fonte preferida e desce até 10 px para caber; se nem assim, corta com `...`.

| Área | Fonte preferida (faixa escolhível) | Largura útil | Caracteres por linha na preferida ("a" / "M") | Linhas |
|---|---|---|---|---|
| S3 4x2 (73 px) | 12 (10 a 16) | 66 px | ~9 / 6 | 2 |
| S3 4x4 | 12 | 66 px | ~9 / 6 | 1 |
| P4 8x6 (121 px) | 12 (10 a 19) | 114 px | ~16 / 10 | 2 |
| N4 tecla | 14 (10 a 24) | 105 px | ~13 / 8 | 2 |
| N4 faixa | 14 | 169 px | ~21 / 13 | 2 |
| D200 tecla | 24 (16 a 36) | 189 px | ~13 / 8 | 2 |
| D200 janela larga | 24 | 451 px | ~32 / 19 | 2 |

- O menor texto aceito pelo código é **10 px**: cerca de 1,8 mm na S3, 1,5 mm na P4, 1,6 mm no N4 e 1,2 mm no D200, pelos ppi acima. **A legibilidade no aparelho não foi medida**; no D200, prefira 16 px ou mais.
- Fonte maior ou grade mais densa reduz as linhas (2 só quando sobram ao menos 36 px para o ícone).

## Regras para quem desenha (recurso, widget, plugin)
1. **Nunca assuma quadrado nem um tamanho fixo.** As proporções vão de 0,76 a 2,34. Teste ao menos 73x45, 73x96, 112x112, 176x112, 121x88, 196x196 e 458x196.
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
| GIF no botão | anima | anima | **mostra parado** |
| Limites de animação | 8 botões por página, 32 quadros, 480 KB por botão, 3 MB por página, atraso mínimo 70 ms (sobe conforme a área: S3 1,0 Mpx/s, P4 6,0 Mpx/s) | 64 quadros, atraso mínimo 100 ms, até 3 quadros por volta de 90 ms (~30 quadros/s somando as telas) | não se aplica |
| Fundo de página | imagem parada dentro dos botões (GIF/vídeo: 1º quadro) | imagem, GIF ou vídeo (até 20 s, ~12 quadros/s) | não tem |

- **GIF enviado:** até 10 MB, 2048x2048, 600 quadros e 100 milhões de pixels somando os quadros. Vídeo de fundo: arquivo até 100 MB.
- **Imagem parada e animação seguem caminhos diferentes no código** (`render.ts` e `anim.ts` na ESP; `n4/runtime.ts` no N4). Ao mudar o enquadramento de um, mude o outro e teste os dois.
- **N4:** a imagem vai girada 180° (o servidor cuida disso); o JPEG perde qualidade até caber no limite, então evite ruído e degradês finos.
- **D200H:** deixou a tecla ou a janela larga **vazia quando recebia uma imagem com nome repetido**; o servidor dá um nome novo a cada envio (visto no aparelho). Não reaproveite nomes.
- **D200:** a imagem precisa ter o tamanho exato (menor vira um quadrado de cor sólida, relato da comunidade, **não medido**).

## O que foi e o que não foi conferido em aparelho (estado na 1.7.2)
- **ES3C28P:** tela, toque e Wi-Fi conferidos em versões anteriores; as correções da 1.7.1 em diante compilam, mas **não foram testadas** nela.
- **JC1060P470C:** testada; bateria não identificada (o monitor de bateria da placa não funciona).
- **N4 Pro:** testado só no macOS.
- **D200H:** testado no macOS; o D200 foi conferido na 1.6.0. Plugins, suspensão, Windows e Linux **não testados** no aparelho.
- Disco, rede e bateria no monitor de recursos e a proporção dos ícones de plugin (posteriores à 1.7.2): conferidos só por testes automáticos, **em nenhum aparelho**.

Mais detalhes: [N4PRO.md](N4PRO.md) · [D200.md](D200.md) · [hardware/ES3C28P.md](hardware/ES3C28P.md) · [hardware/JC1060P470.md](hardware/JC1060P470.md) · [CRIAR-PLUGIN.md](CRIAR-PLUGIN.md) · [ADAPTAR-PLACA.md](ADAPTAR-PLACA.md)
