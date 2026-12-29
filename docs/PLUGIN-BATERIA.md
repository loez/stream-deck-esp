# Plugin "Bateria da Placa"

*[English](en/BATTERY-PLUGIN.md)*

Plugin de exemplo que vem no repositório, em [`plugins-proprios/bateria-esp.deckplugin`](../plugins-proprios/bateria-esp.deckplugin). Mostra a bateria da placa ESP e controla a tela dela.

## Ações
| Ação | O que faz |
|---|---|
| Nível da bateria | mostra a porcentagem e a tensão (verde acima de 30%, amarelo de 15 a 30%, vermelho abaixo de 15%); atualiza a cada 5 s, e tocar atualiza na hora |
| Brilho + / Brilho - | aumenta ou diminui o brilho da tela da placa |
| Apagar tela | apaga a tela; qualquer toque na placa acende de novo |
| Desligar placa | desliga a placa (deep sleep); para ligar, aperte o botão **RESET** dela |

## O que precisa
- Uma placa **ESP conectada**. A leitura de bateria é a do GPIO9 da placa de referência (ES3C28P); sem placa ou sem leitura, o botão mostra "sem leitura".
- Os botões agem sempre na placa ESP, mesmo se colocados no MiraBox N4 Pro ou no Ulanzi D200, que têm brilho e repouso próprios.
- Nada a configurar: sem chave, conta ou senha. Ele só conversa com o app, neste computador.

## Como instalar
Ele **não vem instalado** com o app. Baixe o código do repositório (Code → Download ZIP), extraia e, na tela de **Plugins**, em **Importar de outra pasta ou arquivo .zip**, informe a pasta `plugins-proprios/bateria-esp.deckplugin`. As ações aparecem na biblioteca; arraste para um botão.

Plugins executam código com as permissões do seu usuário. Para criar o seu, veja [Criar plugin](CRIAR-PLUGIN.md).
