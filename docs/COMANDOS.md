# Ação "Executar comando"

*[English](en/COMMANDS.md)*

> **Aviso de segurança.** O comando roda no computador, com as suas permissões, sem janela e sem perguntar. Ligue só se você conhece os comandos de todos os seus botões, e não importe backup com comandos que você não entende. O texto dos comandos vai no backup, **mesmo no backup sem segredos**: não escreva senha no comando (use um script) e confira antes de compartilhar.

Por padrão está **desligada**. Ligue em Configurações > Placa e tela > "permitir executar comandos". A permissão fica só neste computador: não vai em backup nem perfil e só a própria máquina altera. Desligada, o toque (e também segurar, sequência, knob e o botão de testar) mostra um erro e nada roda. A mesma permissão vale para [abrir programas e scripts](#ação-abrir-arquivo-ou-pasta).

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

## Ação "Abrir arquivo ou pasta"

Abre o item com o programa padrão do computador, como um duplo clique. Escolha com os botões "Escolher arquivo…" / "Escolher pasta…" ou cole o caminho completo (ou começando por `~/`). No Linux sem `zenity`/`kdialog` só dá para colar. Vale para todos os aparelhos, e também ao segurar, em sequência e nos lados do giro de um knob.

**Quando pede "permitir executar comandos".** Abrir um programa é executá-lo, então sem a permissão só abrem:

- pastas comuns (no macOS, pacotes como `.app`, `.workflow` ou `.prefPane` contam como programa);
- documentos destes formatos: txt, md, log, csv, tsv, pdf, rtf, docx, xlsx, pptx, odt, ods, odp, png, jpg, jpeg, gif, bmp, webp, tif, tiff, heic, mp3, wav, flac, aac, ogg, m4a, mp4, m4v, mov, mkv, webm e avi.

Tudo o mais pede a permissão: programas, scripts, atalhos (`.lnk`, `.url`, `.desktop`), instaladores, arquivos compactados, `html`/`svg`, Office antigo ou com macros, arquivos sem extensão, alias do Finder, no macOS arquivos com "Abrir com" próprio (ex.: Abrir com o Terminal) e textos (txt, md, log, csv, tsv) com permissão de execução (em discos FAT/exFAT e de rede isso pode valer para todos os textos) e, no Windows, caminhos de rede (`\\servidor\...`), que sem a permissão nem chegam a ser consultados. A conferência é feita a cada toque, no arquivo de verdade (links simbólicos são seguidos).

- O caminho vai direto ao sistema (`open`, `xdg-open`, `ShellExecute`), sem shell: espaços e caracteres especiais não precisam de aspas e não são interpretados. Não há como passar argumentos (para isso use "Executar comando").
- "Abrir" é o que o sistema faria: no Windows um `.ps1` abre no editor, e no Linux um script ou AppImage em geral não é executado. Para executar, use "Executar comando" ou "Abrir um aplicativo".
- **Backup:** o caminho vai no arquivo (ele pode conter o seu nome de usuário). Ao importar, essas ações são listadas junto com os comandos e, sem a sua confirmação, removidas. O caminho precisa existir no computador que importou.
- A placa em modo autônomo não abre nada.

---
A ideia segue o "Run Command" do [OpenDeck](https://github.com/nekename/OpenDeck) (GPL-3.0). Nenhum código dele foi copiado.

## Mudo do microfone
No grupo "Mídia e volume". Um toque silencia, outro reativa; vale em tecla, "ao segurar", sequências, aperto de knob e zona da faixa. A tecla mostra o estado **lido do sistema** (fundo e bolinha verdes = aberto; vermelho com o microfone cortado = mudo; cinza sem bolinha = não deu para ler), relido a cada 4 s e logo depois de um toque.

O que cada sistema realmente silencia:

- **macOS:** depende do microfone; veja [Por que alguns microfones não silenciam no Mac](#por-que-alguns-microfones-não-silenciam-no-mac). Não afeta um app que esteja usando outro microfone.
- **Linux:** mudo de verdade na fonte padrão do PulseAudio/PipeWire. Um app que escolheu outro microfone não é afetado.
- **Windows:** mudo do dispositivo de captura padrão ("console" e "comunicação"). Ainda **não foi validado numa máquina real**.

### Por que alguns microfones não silenciam no Mac
O macOS não tem um "mudo" próprio para a entrada de áudio: um programa só consegue usar o que o aparelho oferece. O app tenta, nesta ordem:

1. **Mudo do próprio microfone**, quando o aparelho tem esse controle.
2. **Volume de entrada em zero**, só se o zero for silêncio (volume mínimo de -60 dB ou menos). Ao reativar, volta o volume anterior (guardado na pasta de dados; se não houver, usa 75% e avisa).
3. **Nenhum dos dois:** a tecla responde "este microfone não pode ser silenciado pelo macOS" e **não fica vermelha**.

O terceiro caso aparece em headsets USB em que o "zero" é apenas o volume mais baixo. Exemplo medido: num Logitech G435 o volume de entrada vai de 0 dB a -33,5 dB, sem comando de mudo, então no zero a voz continua sendo captada, só que mais baixa.

**O que fazer nesse caso:** use o mudo físico do headset, se houver; o mudo do programa de chamada (Discord, Teams, Meet), por atalho ou plugin; ou outro microfone como entrada padrão.

- O volume anterior é guardado por microfone (pelo nome do aparelho): trocar de entrada padrão não aplica o volume de outro. Se o estado do microfone não puder ser lido, um pedido para silenciar não mexe em nada (nunca aumenta o volume).
- Microfones de volume só por canal (vários headsets USB) são ajustados direto pelo Core Audio.
- Apps com "ajuste automático do volume do microfone" podem aumentar o volume de novo (caso 2): a bolinha volta a ficar verde quando isso acontece.
- Os casos 1 e 2 passam nos testes automáticos, mas **não foram conferidos em um aparelho** desse tipo; o caso 3 foi conferido no G435.

## Cronômetro e contagem regressiva
No grupo "Casa inteligente" (ou "Relógio / Clima" > Mostrar). Funcionam em tecla, botão juntado, carrossel, barra fixa, trecho da faixa e knob do N4 e janela larga do D200.

- **Tocar** começa ou pausa; **segurar** zera. Onde não há "segurar" (carrossel e faixa do N4), tocar de novo até 2 s depois de pausar zera. Depois de terminar, tocar zera. Um botão que ficou com uma ação "ao segurar" de antes também se comporta assim (segurar faz a ação; a página mostra o campo para removê-la).
- Apagar o botão, trocar a ação ou o tempo, ou substituir a configuração (importar backup, apagar página ou perfil) descarta a contagem: ela não toca depois. Enquanto existir um botão com ela em qualquer perfil, continua valendo.
- O tempo é calculado pelo relógio do computador: continua contando ao trocar de página ou de perfil. **Fechar o app zera tudo.** Não funciona no modo autônomo (sem o computador).
- A contagem aceita de 1 s a 24 h. Ao terminar, o botão pisca em vermelho por 1 minuto (depois fica vermelho) e o computador avisa com som (desligável por botão): notificação no macOS; `notify-send` e `paplay`, se existirem, no Linux; só o som no Windows.
- A imagem muda uma vez por segundo. N4 e D200 acompanham segundo a segundo; a placa ESP/P4 **por Wi-Fi consulta a cada 1,5 s**, então os segundos podem pular de dois em dois (por cabo, a cada 0,6 s). Não exige firmware novo.

## Alternar com ícone e título por estado
Cada estado pode ser um passo só ou uma **Sequência de passos** (com "Esperar" e "continuar mesmo se um passo falhar"), por exemplo "começar reunião" e "encerrar reunião". A sequência roda em segundo plano; enquanto ela não termina, um novo toque é recusado, e se ela falhar no meio o botão volta ao estado anterior. Passos que alternam (mudo, play/pausa) podem sair de sincronia, porque o botão só lembra qual foi o último toque.

Em "Várias ações" com o modo **Alternar**, cada passo pode ter seu **título**, **ícone** (do pacote local) e **cor de fundo**. O botão mostra os do passo que o **próximo toque** vai executar (ex.: passo 1 "Ligar", passo 2 "Desligar"). O que não for preenchido usa o do botão. O ícone do estado vale mais que a imagem enviada ao botão.

- O estado é a lembrança do app, não uma leitura do aparelho ou programa controlado: se a coisa for ligada por outro caminho, o botão fica trocado (um toque acerta). Para estado real, use as ações que leem o sistema (mudo, mudo do microfone, Home Assistant).
- Um passo que falha não muda o estado. Volta ao 1º passo quando o app reinicia, quando os passos são editados ou numa cópia do botão; mover o botão leva o estado junto. Editar só o título ou a cor do botão não reinicia.

## Decisões destes recursos e o motivo

| Decisão | Motivo |
|---|---|
| Sem "permitir executar comandos", abrem só pastas comuns e uma lista de documentos | Abrir um programa é executá-lo. Uma lista do que pode é mais segura que uma lista do que não pode |
| No macOS, texto com permissão de execução ou arquivo com "Abrir com" próprio pede a permissão, mesmo parecendo documento (em pendrive ou disco de rede, isso pode atingir todos os textos) | O sistema poderia abri-lo num programa que o executa |
| No Windows, caminho `\\servidor\...` sem a permissão nem é consultado. **Limite:** uma unidade de rede mapeada com letra (ex.: `Z:`) não é reconhecida como rede | Consultar o caminho já entrega credenciais ao servidor |
| `win`/`super` é um modificador novo; `cmd` continua como era (Cmd no Mac, Ctrl fora dele) | Nenhum atalho já salvo muda de significado. Os gravados antes com a tecla Windows precisam ser gravados de novo |
| O microfone só aparece como mudo quando há silêncio garantido; senão o app avisa que não consegue | Mostrar "mudo" com o microfone captando é um risco de privacidade |
| Cronômetro com ação "ao segurar" mantém a ação; para zerar, pause e toque de novo em até 2 s | Não mudar o que a pessoa configurou |
| "Alternar" mostra o passo que o **próximo toque** vai executar e guarda o estado só enquanto o app está aberto | A tecla diz o que vai acontecer; o app não lê o estado do aparelho controlado |
| Colar substitui o destino por inteiro, com confirmação; o que o destino não suporta é retirado com aviso | Evitar um botão misturado ou algo descartado em silêncio |

### Decisões da versão 1.12.0

| Decisão | Motivo |
|---|---|
| A atualização só instala com o clique; a verificação automática pode ser desligada | Trocar o programa sem a pessoa pedir seria tirar o controle dela |
| Só vale o pacote do próprio repositório, por HTTPS, com o SHA-256 publicado pelo GitHub (e a assinatura no Mac) | Protege de download corrompido ou trocado. Não protege de um repositório ou conta comprometidos: os pacotes não têm certificado de desenvolvedor |
| A troca é feita com o app fechado, guardando a versão atual; fora do padrão (sem escrita, código-fonte, pasta com outros arquivos) só avisa | Uma atualização que falha não pode deixar a pessoa sem o app nem apagar arquivos dela |
| A página, a API local, o WebSocket dos plugins e o pareamento pedido deste computador só valem para a conta que roda o app | O endereço local é compartilhado por todas as contas do computador |
| Se o sistema não deixa identificar a conta, o acesso fica como antes, com aviso no log | Trancar o dono fora da própria página seria pior |
| A API, a CLI e o MCP têm token próprio e não editam botões, não rodam botões de comando e não leem segredos | Um script ou assistente não deve ganhar o poder de executar o que quiser |
| Plugins só recebem eventos que declaram; do app vai o identificador e o nome, nunca o título da janela | Coletar o mínimo; sem interessado, nada é consultado |
| O plugin do OBS usa o protocolo oficial (obs-websocket 5); a senha fica na configuração local, fora do backup | Não depender de plugin de fabricante nem espalhar a senha |
| GIF no D200H com poucos quadros, poucas teclas e parada no toque, bloqueio e repouso | Cada quadro é um envio pelo mesmo cabo que leva as teclas |
| Cor ou tamanho de título na ESP vão desenhados na imagem pelo servidor | Vale sem gravar firmware novo |
| "Alternar" entre sequências roda em segundo plano, recusa novo toque até terminar e volta o estado se falhar | A placa não espera a resposta por muito tempo, e a tecla não deve mostrar o que não aconteceu |
| Apagar a ESP por inatividade vem desligado ("nunca") e é feito pelo servidor | Quem atualiza não vê mudança; não exige firmware |
| Porta ocupada: o app avisa e não muda de porta sozinho | A placa e os endereços salvos esperam a 8765; o caso conhecido é outro programa (plugin de OBS de fabricante) que a pessoa pode fechar ou reconfigurar |
