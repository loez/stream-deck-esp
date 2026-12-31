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

## Instalar
No app: **Configurações > Plugins de Terceiros > Instalar do GitHub** e cole:

```
https://github.com/loez/stream-deck-esp/tree/main/plugins-proprios/obs.deckplugin
```

## Configurar
1. No OBS: **Ferramentas > Configurações do servidor WebSocket > Ativar**. Em **Mostrar informações de conexão** ficam a porta e a senha.
2. No botão, informe o computador (o padrão é este), a porta (4455) e a senha, e clique em **Conectar**. Vale para todos os botões do plugin.

A senha fica num arquivo de configuração do app neste computador, legível só pelo seu usuário. Ela não vai para o backup nem para o log. O protocolo do OBS não cifra a conexão: para um OBS em outro computador, use só em uma rede sua.
3. Arraste um botão do plugin para a grade. Em **OBS: cena** escolha a cena; em **OBS: mudo de fonte**, a fonte de áudio. As listas vêm do OBS conectado.

## Se não conectar
| Na tecla | Significa | O que fazer |
|---|---|---|
| OBS OFF | OBS fechado, servidor WebSocket desligado ou endereço/porta errados | abra o OBS e confira o passo 1; o plugin tenta de novo a cada 4 s |
| SENHA | o OBS recusou a senha | digite a senha de novo e clique em **Conectar** |
| CENA? / ÁUDIO? | falta escolher | abra o botão e escolha |

- A porta do OBS (4455 por padrão) não pode ser a do app (8765); veja [outro programa na mesma porta](../../docs/INSTALAR.md#outro-programa-na-mesma-porta).
- Os plugins de OBS de outros fabricantes (MiraBox, Ulanzi) não são necessários.

## Testado em
OBS real no macOS, pelo autor em 31/12/2026, na JC1060P470C, no N4 Pro e no D200H, além de testes automáticos com um OBS falso (`npm run test:plugin-obs`). **Ainda não testado:** Windows, Linux, OBS em outro computador e a troca de coleção de cenas com o OBS real (corrigida depois da conferência).
