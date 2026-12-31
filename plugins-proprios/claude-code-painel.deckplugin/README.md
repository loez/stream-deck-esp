# Painel do Claude Code

Uma tecla por sessão do [Claude Code](https://code.claude.com) mostrando o estado ao vivo, pelos [hooks oficiais](https://code.claude.com/docs/en/hooks). Projeto não oficial, sem relação com a Anthropic. [English](README.en.md).

**Só mostra.** Nenhum botão aprova, nega ou envia nada ao Claude Code: você responde no terminal (ou no editor), como sempre.

| Na tecla | Significa |
|---|---|
| TRABALHANDO (ou os minutos) | o Claude está respondendo ou usando ferramentas |
| PERMISSÃO, PERGUNTA ou VER PLANO (amarelo, piscando) | está esperando por você |
| TERMINOU (verde) | acabou a resposta e você ainda não viu |
| OCIOSA (cinza) | parada |
| ERRO (vermelho) | a resposta parou por erro da API |

| Botão | Toque | Knob (N4 Pro) |
|---|---|---|
| **Claude Code: sessão** | escolhe a sessão e mostra o detalhe; marca o fim como visto. **Segurar** (0,8 s) tira do painel | - |
| **Claude Code: sessão escolhida** | na tecla, passa para a próxima sessão | girar troca de sessão; apertar vai para a que espera por você |
| **Claude Code: resumo** | vai para a próxima sessão que espera por você | - |

**Segurar** precisa que o aparelho informe o apertar e o soltar (o N4 Pro informa); onde não funcionar, use **Esquecer todas as sessões** na tela do botão ou espere a validade.

Sem knob (D200H e placas ESP32), o toque na **sessão escolhida** faz o papel de girar e o toque no **resumo** o de apertar o knob.

As teclas de sessão em **Automática** seguem a ordem em que as sessões começaram, da esquerda para a direita e de cima para baixo; a última mostra `+N` se houver mais sessões do que teclas. Dois aparelhos com teclas nas mesmas posições mostram as mesmas sessões. Para fixar, escolha o número da sessão na tela do botão.

## Instalar
No app: **Configurações > Plugins de Terceiros > Instalar do GitHub** e cole:

```
https://github.com/loez/stream-deck-esp/tree/main/plugins-proprios/claude-code-painel.deckplugin
```

## Instalar os hooks
O plugin não altera nada no Claude Code sozinho. Arraste um botão para a grade, abra a tela dele e:

- clique em **Instalar hooks** (duas vezes, para confirmar); ou
- abra **Prefiro colar à mão** e junte o trecho ao seu `~/.claude/settings.json`.

O botão guarda uma cópia do arquivo anterior (`settings.json.backup-claude-painel-<data>`, na mesma pasta), acrescenta só as entradas do painel e recusa um arquivo que não seja JSON válido. **Remover hooks** tira só essas entradas. Depois de instalar, abra uma sessão nova do Claude Code ou envie uma mensagem numa aberta: cada sessão só aparece no primeiro evento dela (os hooks instalados aparecem em `/hooks`).

**Antes de desinstalar o plugin, clique em Remover hooks** e, se quiser, apague a pasta `~/.stream-deck-claude-painel`.

## Privacidade e segurança
- Os hooks entregam ao programa local comandos, caminhos e textos. Ele guarda **só**: nome da pasta do projeto, estado, nome da ferramenta que pede permissão e horários. Comando, argumentos, caminho completo, prompt, resposta e transcript não são gravados nem registrados. O identificador da sessão vira um resumo (hash) no nome do arquivo.
- O canal é uma pasta na sua pasta pessoal (`~/.stream-deck-claude-painel`, só para o seu usuário: `0700`; no Windows, a proteção é a do seu perfil). Não há porta de rede.
- O app fechado não atrasa nada: o hook só grava um arquivo e sai. Os hooks são assíncronos (menos o de fim de sessão, que é rápido), sempre saem com código 0 e não escrevem nada, então não podem aprovar nem negar.
- Dá para esconder o nome do projeto (útil em reunião ou transmissão).
- Para mostrar se os hooks estão instalados, o plugin lê o `settings.json` quando a tela do botão está aberta; o conteúdo não sai dele.

## Como os hooks rodam
Com o Node instalado (18 ou mais novo, nos lugares padrão), o hook usa esse Node. Sem ele, usa o próprio programa do app em modo Node; **no Windows, esse segundo caminho precisa do Git for Windows**. Se o app ou o Node mudar de lugar, a tela do botão mostra "Incompletos ou desatualizados": clique em **Instalar hooks** de novo.

## Limites
- Depois que você aprova um pedido, a tecla só volta a "trabalhando" quando a ferramenta termina (não existe hook de "aprovado").
- Um terminal fechado à força não avisa o fim: segure a tecla, use **Esquecer todas** ou espere a validade (12 h).
- Só as sessões que rodam neste computador e com este usuário. Sessões na nuvem, por SSH ou dentro do WSL (com o app no Windows) não aparecem.
- Alguns eventos (`Interrupt`) exigem uma versão recente do Claude Code (2.1.335 ou mais nova).
- Políticas da empresa (`allowManagedHooksOnly`) ou `disableAllHooks` impedem os hooks.

## Testado em
Conferido pelo autor em 31/12/2026, no macOS, no MiraBox N4 Pro, com os hooks instalados no Claude Code de verdade. Há também testes automáticos com um host falso, eventos de hook simulados e um `settings.json` falso (`node node/test/plugin-claude-code-painel.ts`). **Ainda não testado:** D200H, ESP32, Windows e Linux.
