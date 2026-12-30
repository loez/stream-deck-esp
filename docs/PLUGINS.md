# Plugins

Lista de plugins para o Stream Deck ESP. [English](en/PLUGINS.md) · Quer criar um? Veja [Criar plugin](CRIAR-PLUGIN.md).

**Como instalar:** no app, **Configurações > Plugins de Terceiros > Instalar do GitHub**, e cole o endereço da tabela.

> **Atenção:** um plugin é um programa e roda no seu computador com as mesmas permissões do app. Os da comunidade ficam nos repositórios dos autores e **não são revisados nem mantidos por nós**: estar nesta lista não é garantia de segurança nem de funcionamento. Instale só o que você confia.

## Feitos por nós

| Plugin | O que faz | Endereço para instalar | Testado em | Precisa de conta ou chave |
|---|---|---|---|---|
| [Bateria da Placa](PLUGIN-BATERIA.md) | Bateria da placa ESP, brilho, apagar a tela e desligar | `https://github.com/loez/stream-deck-esp/tree/main/plugins-proprios/bateria-esp.deckplugin` | ES3C28P e JC1060P470C (7"), macOS. Na de 7", o nível da bateria ainda não aparece | Não |
| [Tocador Remoto](../plugins-proprios/tocador-remoto.deckplugin/README.md) | Controla o player e mostra o que está tocando, para Spotify (não é produto da Spotify) | `https://github.com/loez/stream-deck-esp/tree/main/plugins-proprios/tocador-remoto.deckplugin` | Só testes automatizados no macOS com um servidor falso; ainda não testado com conta real nem em aparelho | Sim: Spotify Premium e um Client ID seu |
| [Casa Inteligente (Tuya)](PLUGIN-CASA-INTELIGENTE.md) | Ar-condicionado, tomadas e TV por IR do Smart Life / Tuya Smart (não oficial) | `https://github.com/loez/stream-deck-esp/tree/main/plugins-proprios/casa-inteligente-tuya.deckplugin` | **Não testado** com conta nem aparelhos reais; só testes automáticos com servidor falso | Sim: projeto próprio na Tuya Cloud |
| [Projetor JMGO (Android TV)](PLUGIN-PROJETOR-JMGO.md) | Liga/desliga, volume e mudo pela rede local (não oficial) | `https://github.com/loez/stream-deck-esp/tree/main/plugins-proprios/projetor-jmgo.deckplugin` | Projetor JMGO real, macOS; e testes automáticos | Não (pareamento pelo código na tela) |

## Da comunidade

| Plugin | O que faz | Autor | Endereço para instalar | Sistemas e aparelhos testados | Precisa de conta ou chave |
|---|---|---|---|---|---|
| *Ainda não há nenhum. O seu pode ser o primeiro.* | | | | | |

## Para aparecer na lista

O plugin precisa:
- estar num repositório **público** no GitHub, com **licença** de código aberto;
- instalar pelo endereço (com `plugin.json` e, se usar dependências, o `node_modules` junto — veja [Instalar e distribuir](CRIAR-PLUGIN.md#12-instalar-e-distribuir));
- **não** levar chave, token, senha ou dado pessoal no código;
- **não** se apresentar como oficial de uma marca, nem usar ícones que você não pode distribuir;
- dizer em que sistemas e aparelhos foi testado.

**[Cadastrar meu plugin](https://github.com/loez/stream-deck-esp/issues/new?template=plugin.yml)** (formulário no GitHub). Quem preferir pode abrir um pull request acrescentando a linha na tabela. Podemos recusar ou retirar da lista um plugin que saia dessas regras.
