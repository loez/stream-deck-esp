# Tela grande: barra fixa, blocos, modelos, perfis por app e mixer

*[English](en/LARGE-SCREEN.md)*

Com uma tela como a da Guition JC1060P470C (7", grade de até 8x6 = 48 botões), dá para organizar muito mais coisa. Tudo abaixo é configuração do servidor: **nenhum firmware novo**, a placa só recebe botões (juntados e deslizantes, como sempre).

**Carrossel:** um botão pode alternar entre vários widgets, monitores ou plugins ([guia](CARROSSEL.md)).

## Barra fixa
Uma linha (embaixo ou em cima) ou coluna (esquerda ou direita) da grade que aparece **em todas as páginas**: navegação, volume, mudo, "Início"...
- Ligue em **Configurações → grade → Barra fixa**. Clique em um botão dela para editar (a barra é uma página oculta, editada como qualquer outra; botões podem ser juntados **ao longo** dela).
- Os botões da página que ficavam nessa área ficam guardados e **voltam** se a barra for desligada.
- A imagem da barra não é baixada de novo a cada troca de página.
- Não vale no modo autônomo (a placa mostra só a página escolhida lá).

## Blocos prontos
Selecione um botão **vazio** e escolha em "Bloco pronto" (barra abaixo da grade): relógio 2x2, clima 2x2, Tocando agora 3x3, monitor de recursos, notificações, volume/brilho (deslizante alto ou largo) e o **mixer de áudio**. O servidor usa o maior tamanho que couber a partir daquele canto e nunca invade a barra fixa.

O **monitor de recursos** mostra, do computador: CPU, GPU, RAM, disco, rede (download e upload), bateria ou o resumo CPU/GPU/RAM (a partir da v1.8.0 para disco, rede e bateria). Escolha em **Mostrar**, no painel do botão. Sem bateria (PC de mesa) ou sem leitura da GPU, aparece `--`.

## Modelos de página ("+")
- **Painel (dashboard)**: Tocando agora, relógio, clima, volume, recursos, notificações e brilho, encaixados na grade atual.
- **Mixer de áudio**: um deslizante por app (veja abaixo) mais Tocando agora e relógio.

## Perfis por app
No "+": VS Code, Figma, Photoshop, Premiere Pro e Chrome. A página nasce com os atalhos do app (`Cmd` vira `Ctrl` fora do Mac) e **vinculada ao app**: quando ele vem para a frente, a placa troca de página sozinha (troca automática). Se o app não estiver instalado, a página é criada sem vínculo e você vincula depois no menu da página.
Se mais de um app combinar (por exemplo Google Chrome, Brave e Edge), o vínculo usa o primeiro da lista do perfil (o Google Chrome vem antes); utilitários como o "Chrome Remote Desktop" são ignorados.
Atalhos e texto **não são enviados quando o app em foco é o próprio Stream Deck ESP** (a janela de configuração): o toque mostra "abra o app de destino". Teste os atalhos com o app de destino na frente (ou pela placa).
**"Do app em foco…"**: clique, troque para o app e espere; a página é criada e vinculada a ele (com o perfil, se houver um que combine).

## Mixer de áudio (volume por app)
Um controle deslizante "Volume de um app" aceita o nome do app:

| Sistema | O que funciona |
|---|---|
| macOS | Spotify (`spotify`) e Apple Music (`music`): o macOS não deixa controlar o volume de outros apps de fora |
| Linux | qualquer app tocando (`discord`, `firefox`...), via `pactl` (PulseAudio/PipeWire); o Spotify também por `playerctl` |
| Windows | qualquer app com som (sessões de áudio do Core Audio, pelo nome do processo). **Implementado, ainda não validado em hardware real** |

O app só aparece quando está tocando. O campo sugere os apps com som agora.

## Ícone do site
No botão **Abrir um site**, o botão **Ícone do site** baixa o ícone direto do site digitado (`apple-touch-icon`, `icon` ou `/favicon.ico`, SVG/PNG antes de ICO) e o centraliza no botão (fundo claro se o logo for escuro). Nada passa por serviço de terceiros: o único pedido vai ao próprio site. `npm run test:favicon`.

## Fundo por botão
Placas ESP e D200/D200H. No painel do botão, **Imagem de fundo…** escolhe uma imagem parada (JPEG, PNG etc., até 25 MB; GIF e vídeo não) e recorta na proporção dele (botão juntado e janela larga do D200 inclusive). Cada botão tem a sua; ela vale mais que o fundo da página. **Tirar o fundo**, a lixeira ou a tecla Delete removem (o arquivo é apagado quando nenhum botão ou perfil o usa). Entra no backup.

Sobre qualquer fundo (do botão ou da página) não há cartão nem tarja: a imagem aparece inteira, e textos e desenhos ganham sombra. **Cartões e tarjas sobre o fundo** (Configurações > Aparelho e tela) devolve uma placa de 25 a 75% atrás de widgets e dos nomes. Sem fundo, nada muda.

Continuam opacos: capa de álbum, fotos opacas enviadas como ícone, imagens de plugin com fundo próprio e os avisos passageiros. O preenchimento do controle deslizante na placa ESP é desenhado pelo firmware. No modo autônomo, relógio, clima e bateria são desenhados pela própria placa e não mostram o fundo.

## Apagar a tela por inatividade (placas ESP)
Em **Configurações > Placa e tela**, **Apagar a tela após** apaga a tela da placa depois de 1 a 60 minutos sem toque (padrão: **nunca**). Qualquer toque acende, e esse primeiro toque não aciona botão. Contam como uso o toque, o arrastar de um controle e o deslizar entre páginas; um toque em área vazia com a tela já acesa não chega ao computador e não conta. Vale para as placas ESP pelo Wi-Fi ou pelo cabo, sem gravar firmware. O N4 Pro e o D200 têm o ajuste próprio deles. Com o computador bloqueado, **Apagar a tela** e **Screensaver** (em **Ao bloquear o computador**) mandam; com **Manter a tela como está**, a contagem continua. Ao desbloquear, ela recomeça. Sem o computador (modo autônomo) este ajuste não se aplica.

## Testes
`npm run test:blocks` (barra fixa, blocos, modelos, perfis, mixer, leitura do `pactl`).
