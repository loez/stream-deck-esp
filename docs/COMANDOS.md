# Ação "Executar comando"

*[English](en/COMMANDS.md)*

> **Aviso de segurança.** O comando roda no computador, com as suas permissões, sem janela e sem perguntar. Ligue só se você conhece os comandos de todos os seus botões, e não importe backup com comandos que você não entende. O texto dos comandos vai no backup, **mesmo no backup sem segredos**: não escreva senha no comando (use um script) e confira antes de compartilhar.

Por padrão está **desligada**. Ligue em Configurações > Placa e tela > "permitir executar comandos". A permissão fica só neste computador: não vai em backup nem perfil e só a própria máquina altera. Desligada, o toque (e também segurar, sequência, knob e o botão de testar) mostra um erro e nada roda.

| Campo | O que faz |
| --- | --- |
| Comando ao apertar | obrigatório, uma linha |
| Comando ao soltar | opcional. No N4 e no D200 roda ao soltar a tecla; na placa ESP, no botão de testar e em toques sem "soltar", logo depois do de apertar (esperando-o terminar por até 5 s) |
| Gravar a saída num arquivo | opcional; caminho completo ou começando por `~/`. Grava (sobrescreve) saída e erros do comando de apertar quando ele termina |
| Mostrar na tecla | a saída vira o texto da tecla (até 8 linhas de 60 caracteres; aparece o que couber, na fonte que couber), até a próxima execução ou o app reiniciar |

- **Shell:** macOS e Linux usam o seu shell de login (`-lc`); no Windows é o `cmd.exe` (`.bat` e `.ps1` podem ser chamados pelo caminho; use aspas se houver espaços). A pasta inicial é a sua pasta de usuário. Não há entrada de teclado: um comando que pergunta algo não recebe resposta.
- **Windows:** caminho com espaços precisa de aspas, por exemplo `"C:\Program Files\...\programa.exe"`.
- **Giro de knob (MiraBox N4 Pro):** escolha "Executar comando" em "Ao girar". `%d` vira o número de passos com sinal (negativo = anti-horário), por exemplo `meu-script %d`; em comandos de giro, todo `%d` é substituído (menos variáveis do cmd como `%date%`). Girando rápido, os passos se somam enquanto o comando anterior roda, e só um processo por knob fica rodando. Vale também para "Executar comando" num dos sentidos.
- **Ação de segurar (600 ms):** se o botão tiver uma, o toque curto roda "apertar" e "soltar" quando você solta; segurando, roda só a ação de segurar (e o "soltar" dela quando a tecla for solta).
- **Sequência:** o passo espera o comando terminar; não tem "ao soltar" nem texto na tecla.
- **Limites:** o toque espera 1,2 s e o comando segue rodando; depois de 10 minutos é encerrado (aviso no log e, se ligado, na tecla); no máximo 4 ao mesmo tempo; guarda até 256 KB de saída.
- A placa em **modo autônomo** nunca executa comandos.

---
A ideia segue o "Run Command" do [OpenDeck](https://github.com/nekename/OpenDeck) (GPL-3.0). Nenhum código dele foi copiado.
