# Controle de Voz (Discord)

*[English](README.en.md)*

Plugin do Stream Deck ESP para o app Discord: microfone, fones, apertar para falar, canais de voz e volumes, pelo IPC local do próprio app.
**Projeto não oficial, sem vínculo com a Discord Inc.** Discord é marca da Discord Inc. Os ícones são próprios.

> **Testado no app Discord real** em macOS com o MiraBox N4 Pro (01/01/2027) e em testes automáticos com um Discord simulado. Câmera, tela, volume por participante, Windows e Linux: não testado.

## O que faz
| Ação | O que faz |
|---|---|
| Microfone (mudo) | alterna, silencia ou reativa; o ícone mostra o estado |
| Ensurdecer | alterna, liga ou desliga; o ícone mostra o estado |
| Apertar para falar | fala enquanto segurar; um toque curto (placa ESP) liga e o próximo desliga |
| Modo de entrada | detecção de voz ou apertar para falar |
| Entrar no canal de voz | entra no canal escolhido; tocar de novo sai. "Forçar" só se marcado |
| Sair da chamada | sai do canal atual |
| Volume de voz | entrada (0 a 100) ou saída (0 a 200), em tecla ou knob |
| Volume de participante | volume ou mudo de uma pessoa do canal, em tecla ou knob |
| Câmera / Compartilhar tela | liga ou desliga; aparecem como indisponíveis se o Discord não liberar a permissão |

## Como criar o seu aplicativo e pegar o Client ID
1. Entre em <https://discord.com/developers/applications> com **a mesma conta** do app Discord e clique em **New Application** (o nome **não** deve ter "Discord"; por exemplo, "Meu deck"). Aceite os termos de desenvolvedor.
2. Em **OAuth2**, cadastre o **Redirect** `http://localhost`, ligue **Public Client** e salve.
3. Copie o **Client ID** (Application ID). **Nunca** copie nem use o *Client Secret*.
4. Com o Discord para desktop aberto, arraste uma ação para um botão, cole o Client ID na configuração, clique em **Conectar** e aprove o pedido que aparece **dentro do Discord**.
5. Se aparecer `invalid_scope`, confira se o aplicativo é da mesma conta, ou adicione a conta em **App Testers** e conecte de novo.

As permissões de voz são **oficialmente restritas a parceiros** da Discord. Na prática funcionam para o dono do aplicativo e até 50 App Testers, e o Discord pode mudar isso a qualquer momento.

## Termos de uso e privacidade
- Uso pessoal; software oferecido como está (MIT), sem garantias. Ao criar o aplicativo você aceita os termos de desenvolvedor do Discord.
- Privacidade: Client ID, tokens e o seu nome de exibição e ID ficam só neste computador, em `config.json` na pasta do plugin (0600, fora do backup do app). O servidor, canal ou pessoa escolhidos ficam na configuração do botão (essa entra no backup).
- O plugin lê as configurações de voz, o canal de voz atual e os participantes, os servidores e canais, e o estado da câmera e do compartilhamento. **Não lê mensagens.**
- Só conversa com o Discord deste computador e com `discord.com`. Nada vai ao autor nem a terceiros.
- **Desconectar** apaga tudo na hora; apagar o plugin também. Para retirar a permissão na conta: Configurações do usuário > Aplicativos autorizados.

## Limites
- Quando o plugin desconecta (ou o app fecha), o **Discord desfaz** as configurações de voz que o plugin mudou.
- "Apertar para falar" só tem efeito com o Discord nesse modo de entrada.
- O Discord aceita poucas conexões por minuto: com ele fechado, o plugin tenta de novo a cada 30 segundos.
- Webhooks e soundboard ficaram para depois.
- Não quer criar um aplicativo? Use o botão **nativo de atalho de teclado** com o atalho definido no Discord (não mostra o estado).

Testes: `cd node && npm run test:plugin-discord` (Discord simulado).
Licença: MIT ([LICENSE](LICENSE)).
