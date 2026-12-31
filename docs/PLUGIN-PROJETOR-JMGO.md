# Plugin Projetor JMGO (Android TV)

[English](en/JMGO-PROJECTOR-PLUGIN.md) · Código: [`plugins-proprios/projetor-jmgo.deckplugin`](../plugins-proprios/projetor-jmgo.deckplugin)

Liga/desliga, volume e mudo de um projetor JMGO com Android TV, pela rede local, sem conta nem nuvem. Projeto **não oficial**, sem relação com a JMGO nem com o Google.

> **Situação dos testes:** conferido pelo autor em 30/12/2026, num projetor JMGO real, no macOS: pareamento e controle. Há também testes automáticos com um aparelho falso. Windows, Linux e outros aparelhos Android TV / Google TV (que falam o mesmo protocolo) **não foram testados**.

## Protocolo e termos

Usa o "Android TV Remote" v2 (portas 6466 e 6467), o mesmo do controle do app Google TV, com pareamento por código na tela. **Não há especificação pública oficial** para programas de terceiros: ele é conhecido por engenharia reversa da comunidade ([androidtvremote2](https://github.com/tronikos/androidtvremote2), [integração do Home Assistant](https://www.home-assistant.io/integrations/androidtv_remote)). Não encontramos termos do Google ou da JMGO que o permitam ou proíbam para este uso. Uma atualização do aparelho pode quebrar o plugin.

## Instalar e parear

1. Projetor ligado e na **mesma rede** do computador (redes de convidado costumam isolar os aparelhos).
2. No app: **Configurações > Plugins de Terceiros > Instalar do GitHub**, com `https://github.com/loez/stream-deck-esp/tree/main/plugins-proprios/projetor-jmgo.deckplugin`.
3. Arraste **Projetor: liga/desliga** para um botão e abra a tela dele.
4. Clique em **Procurar na rede** e escolha o projetor (ou digite o IP, visto nas configurações de rede dele).
5. Clique em **Parear**. O projetor mostra um código de 6 caracteres; digite-o e confirme.

O pareamento vale para todos os botões do plugin. Para voltar atrás, use **Esquecer** (e, se o aparelho listar controles pareados, remova "Stream Deck ESP").

No macOS, autorize o acesso à **Rede Local** se o sistema pedir (Ajustes > Privacidade e Segurança > Rede Local). No Windows, permita o app no firewall para redes privadas.

## Ligar o projetor desligado (Wake-on-LAN)

Desligado, o projetor sai da rede. O plugin manda um pacote **Wake-on-LAN** para o MAC dele, aprendido sozinho na primeira conexão (ou digitado na tela). É preciso que o aparelho tenha o despertar pela rede / "ligar por Wi-Fi" ativado, quando existir (**o nome do menu no JMGO não foi confirmado**). Acordar pode levar de 5 a 45 segundos, e alguns modelos não acordam por Wi-Fi ou depois de tirados da tomada.

Sugestão: reserve um IP fixo para o projetor no roteador. Se o IP mudar, o plugin tenta reencontrá-lo pelo nome anunciado na rede.

## Ações

| Ação | Tocar | Knob |
|---|---|---|
| Projetor: liga/desliga | desliga, ou liga (rede/Wake-on-LAN) | |
| Projetor: volume + / volume - | muda o volume | |
| Projetor: mudo / volume | silencia | girar muda o volume |

As teclas usam imagens por estado (ligado/desligado, volume, mudo), as mesmas da extensão original; antes de parear, mostram o ícone da ação.

## Problemas

| Sintoma | O que ver |
|---|---|
| Nada encontrado | mesma rede, projetor ligado, permissão de Rede Local / firewall; digite o IP |
| "Não alcancei o projetor" | IP errado ou aparelho desligado |
| "Código incorreto" | clique em Parear de novo para um código novo |
| Não liga | veja o MAC na tela do botão e o despertar pela rede no projetor |
| Botão OFFLINE | o plugin tenta reconectar sozinho |

## Dados guardados

Endereço, MAC e o certificado do pareamento ficam na pasta de dados do app, num arquivo que só o seu usuário lê (0600 no macOS e Linux), sem criptografia, fora do backup. O log não leva IP nem MAC.

## Se você usava o projetor no plugin antigo "Smart Life"

Este é um plugin **novo, separado**: convive com o antigo, mas **não herda** nada dele. Adicione os botões novos, pareie de novo (o certificado antigo não é copiado) e só então apague os botões antigos. Instale e teste este **antes** de atualizar o [plugin Casa Inteligente](PLUGIN-CASA-INTELIGENTE.md): depois da atualização os botões antigos do projetor deixam de funcionar.
