# OBS Studio

Botões para o OBS Studio pelo **servidor WebSocket que já vem nele** (OBS 28 ou mais novo, protocolo obs-websocket 5). Projeto não oficial, sem relação com o OBS Project.

| Botão | O que faz | O que mostra |
|---|---|---|
| Cena | vai para a cena escolhida | destaca a cena no ar |
| Gravar | começa ou para a gravação | gravando / pausado |
| Pausar gravação | pausa ou retoma | pausado |
| Transmitir | começa ou encerra a transmissão | ao vivo |
| Mudo de fonte | silencia ou reativa uma fonte de áudio | microfone cortado quando mudo |
| Câmera virtual | liga ou desliga | ligada |
| Salvar replay | salva o buffer de replay (precisa estar ligado no OBS) | |

## Configurar
1. No OBS: **Ferramentas > Configurações do servidor WebSocket > Ativar**. Em **Mostrar informações de conexão** ficam a porta e a senha.
2. No botão, informe o computador (o padrão é este), a porta (4455) e a senha, e clique em **Conectar**. Vale para todos os botões do plugin.

A senha fica num arquivo de configuração do app neste computador, legível só pelo seu usuário. Ela não vai para o backup nem para o log. O protocolo do OBS não cifra a conexão: para um OBS em outro computador, use só em uma rede sua.
