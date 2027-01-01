# Plugins

Lista de plugins para o Stream Deck ESP. [English](en/PLUGINS.md) · Quer criar um? Veja [Criar plugin](CRIAR-PLUGIN.md).

**Como instalar:** no app, **Configurações > Plugins de Terceiros > Instalar do GitHub**, e cole o endereço da tabela.

> **Atenção:** um plugin é um programa e roda no seu computador com as mesmas permissões do app. Os da comunidade ficam nos repositórios dos autores e **não são revisados nem mantidos por nós**: estar nesta lista não é garantia de segurança nem de funcionamento. Instale só o que você confia.

**Os nossos também estão na Loja:** **Configurações > Plugins de Terceiros > Loja** (nas versões do app que têm essa aba). Escolha e clique em **Instalar**; quando houver versão nova aparece **Atualizar**.

## Loja
- Só os plugins deste projeto. Os da comunidade ficam fora: instale pelo endereço.
- O app consulta a loja **apenas quando você abre a aba** (ou clica em "Atualizar lista"). Não há aviso em segundo plano, e o pedido não leva dado nem identificador seu (o GitHub vê o seu endereço IP).
- A loja só instala pacotes do repositório do projeto, confere o SHA-256 anunciado no catálogo e que o pacote é o plugin e a versão escolhidos. O catálogo não é assinado: isso protege contra download trocado ou corrompido, não contra a invasão do repositório.
- Seus botões, `config.json`, `buttons.json` e certificados ficam. Se a troca falhar, a versão anterior volta.
- O app pede confirmação quando o plugin instalado veio de outro lugar (outro repositório, `.zip`, pasta) ou é a versão do Ulanzi. Plugin com pasta de código vinculada não é tocado.
- Selo **experimental**: ainda não testado em aparelho ou conta real. "Requer app X": atualize o app antes.
- Sem internet, a loja mostra a última lista guardada, sem instalar.

## Feitos por nós

| Plugin | O que faz | Endereço para instalar | Testado em | Precisa de conta ou chave |
|---|---|---|---|---|
| [Bateria da Placa](PLUGIN-BATERIA.md) | Bateria da placa ESP, brilho, apagar a tela e desligar | `https://github.com/loez/stream-deck-esp/tree/main/plugins-proprios/bateria-esp.deckplugin` | ES3C28P e JC1060P470C (7"), macOS. Na de 7", o nível da bateria ainda não aparece | Não |
| [Tocador Remoto (Spotify)](../plugins-proprios/tocador-remoto.deckplugin/README.md) | Controla o player e mostra o que está tocando, para Spotify (não é produto da Spotify) | `https://github.com/loez/stream-deck-esp/tree/main/plugins-proprios/tocador-remoto.deckplugin` | Conta Spotify Premium real, macOS; e testes automáticos | Sim: Spotify Premium e um Client ID seu |
| [Casa Inteligente (Tuya)](PLUGIN-CASA-INTELIGENTE.md) | Ar-condicionado, tomadas e TV por IR do Smart Life / Tuya Smart (não oficial) | `https://github.com/loez/stream-deck-esp/tree/main/plugins-proprios/casa-inteligente-tuya.deckplugin` | Ar e tomada Wi-Fi pela rede local, conta e aparelhos reais, macOS e MiraBox N4 Pro (01/01/2027); e testes automáticos. Infravermelho: não testado | Sim: projeto próprio na Tuya Cloud |
| [Projetor JMGO (Android TV)](PLUGIN-PROJETOR-JMGO.md) | Liga/desliga, volume e mudo pela rede local (não oficial) | `https://github.com/loez/stream-deck-esp/tree/main/plugins-proprios/projetor-jmgo.deckplugin` | Projetor JMGO real, macOS; e testes automáticos | Não (pareamento pelo código na tela) |
| [OBS Studio](../plugins-proprios/obs.deckplugin/README.md) | Cenas, gravação, transmissão, áudio e câmera virtual pelo WebSocket do OBS (não oficial) | `https://github.com/loez/stream-deck-esp/tree/main/plugins-proprios/obs.deckplugin` | OBS real, macOS (31/12/2026), na JC1060P470C, no N4 Pro e no D200H; e testes automáticos. Windows e Linux: não testado | Não (senha do servidor WebSocket do OBS) |
| [Painel do Claude Code](../plugins-proprios/claude-code-painel.deckplugin/README.md) | Uma tecla por sessão do Claude Code com o estado ao vivo; só mostra (não oficial) | `https://github.com/loez/stream-deck-esp/tree/main/plugins-proprios/claude-code-painel.deckplugin` | macOS, MiraBox N4 Pro (31/12/2026), e testes automáticos. D200H, ESP32, Windows e Linux: não testado | Não (instalar os hooks pela tela do botão) |
| [Soundboard](../plugins-proprios/soundboard.deckplugin/README.md) | Toca os seus arquivos de som: tocar/parar, repetir, volume e parar tudo | `https://github.com/loez/stream-deck-esp/tree/main/plugins-proprios/soundboard.deckplugin` | macOS, MiraBox N4 Pro (31/12/2026), e testes automáticos. D200H, ESP32, Windows e Linux: não testado | Não |
| [GitHub](../plugins-proprios/github.deckplugin/README.md) | PRs para revisar, meus PRs, notificações e status de workflow (só leitura) | `https://github.com/loez/stream-deck-esp/tree/main/plugins-proprios/github.deckplugin` | macOS, MiraBox N4 Pro (31/12/2026), e testes automáticos. D200H, ESP32, Windows e Linux: não testado | Login do `gh` ou token |
| [Docker e portas](../plugins-proprios/docker.deckplugin/README.md) | Contêineres e projetos Compose ao vivo, iniciar/parar o escolhido e aviso de porta local fora do ar | `https://github.com/loez/stream-deck-esp/tree/main/plugins-proprios/docker.deckplugin` | macOS, MiraBox N4 Pro (31/12/2026), e testes automáticos. D200H, ESP32, Windows e Linux: não testado | Docker instalado (para as teclas de contêiner) |
| [Controle de Voz (Discord)](../plugins-proprios/controle-de-voz.deckplugin/README.md) | Microfone, fones, apertar para falar, canais e volumes de voz, para o app Discord (não oficial) | `https://github.com/loez/stream-deck-esp/tree/main/plugins-proprios/controle-de-voz.deckplugin` | Discord real, macOS e MiraBox N4 Pro (01/01/2027): mudo, ensurdecer, apertar para falar, entrar no canal e volume; e testes automáticos. O restante: não testado | Sim: Discord desktop e um Client ID seu |
| [Estação de Energia](../plugins-proprios/estacao-energia.deckplugin/README.md) | Bateria, watts, tempo e saídas de estações de energia pela nuvem, compatível com EcoFlow (não oficial) | `https://github.com/loez/stream-deck-esp/tree/main/plugins-proprios/estacao-energia.deckplugin` | Estação e conta reais, macOS e MiraBox N4 Pro (01/01/2027): bateria, watts de saída e saída AC; e testes automáticos. O restante: não testado | Sim: chaves de desenvolvedor da EcoFlow, ou e-mail e senha do aplicativo (modo não oficial) |

## Antes de usar os nossos
- **Já instalou algum?** Para receber as telas de configuração novas e os ícones atuais, atualize o plugin: instale de novo pelo mesmo endereço da tabela (atualiza no lugar; atualizar só o app não troca os arquivos do plugin).
- **Suas chaves são suas e ficam no seu computador.** Nenhum plugin traz chave, token ou conta nossa: você cria o seu aplicativo ou projeto no serviço. O que é salvo não entra no backup do app. **Desconectar** ou apagar o plugin é o jeito de retirar o acesso; retire também no site do serviço.
- **Nenhum é oficial** nem revisado pelas marcas citadas. Os serviços mudam regras e limites sem avisar, e um plugin pode parar de funcionar.
- **Spotify:** exige Premium e um Client ID seu (não o *client secret*). O aplicativo "Personal" vale para você e até cinco pessoas, para uso pessoal. O login vence em **180 dias** (renovar o token não estende o prazo); depois é entrar de novo ([documentação da Spotify](https://developer.spotify.com/documentation/web-api/concepts/refresh-tokens), lida em 30/12/2026).
- **Tuya:** o plano gratuito tem cota de chamadas e proíbe uso comercial; acabada a cota, os botões param até ela voltar ([detalhes](PLUGIN-CASA-INTELIGENTE.md#antes-de-começar-termos-e-limites)).
- **OBS Studio:** não precisa dos plugins de OBS de outros fabricantes; deixe o servidor WebSocket do OBS numa porta diferente da usada pelo app (8765). O padrão dele é 4455.
- **Controle de Voz (para o app Discord):** as permissões de voz são oficialmente restritas a parceiros da Discord (funcionam para o dono do aplicativo e os testadores, e isso pode mudar). Quando o plugin desconecta, o Discord desfaz as configurações de voz que ele mudou. Sem aplicativo, dá para usar o botão nativo de atalho de teclado.
- **Estação de Energia:** desligar uma saída pede um segundo toque, mas sequências, carrossel e ações múltiplas também acionam o aparelho. O modo de e-mail e senha usa uma API não oficial: pode parar de funcionar, a conta pode ser bloqueada e pode contrariar os termos da EcoFlow.
- **Projetor JMGO:** usa o protocolo do controle do Android TV, sem especificação oficial para programas de terceiros.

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
