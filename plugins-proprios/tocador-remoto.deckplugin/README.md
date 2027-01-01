# Tocador Remoto (Spotify)

*[English](README.en.md)*

Plugin do Stream Deck ESP que controla o player da sua conta e mostra o que está tocando. **Para Spotify.** Exige **Spotify Premium** e um **Client ID seu**.
Não é um produto da Spotify, não tem o apoio dela e não é revisado por ela. Spotify é marca registrada da Spotify AB.

## O que faz
| Ação | O que faz |
|---|---|
| Tocar / Pausar | toca ou pausa; a tecla mostra capa, nome e artista (ou só o ícone, se você preferir) |
| Tocando agora | capa, título e artista; tocar **abre a faixa na Spotify** |
| Próxima / Anterior | troca de faixa |
| Volume + / - / fixo | volume do aparelho que está tocando |
| Mudo (knob: volume) | silencia e volta; num knob, girar muda o volume |
| Curtir | salva ou remove das Músicas Curtidas |
| Repetir / Aleatório | alterna o modo |
| Tocar playlist | começa uma playlist sua (ou de um link colado) |

Capas e nomes aparecem inteiros, sem nada desenhado por cima. Para ler o nome completo, marque no botão "mostrar na placa o texto que o plugin envia".
**Deixe uma tecla com capa (Tocar / Pausar ou Tocando agora) na mesma página dos outros controles:** a política da Spotify não permite comandar a reprodução sem mostrar capa, dados da faixa e a marca.

## Como criar o seu aplicativo e pegar o Client ID
1. Entre em <https://developer.spotify.com/dashboard> com a sua conta **Premium** e aceite os termos de desenvolvedor.
2. Clique em **Create app**. Nome e descrição são livres (o nome **não** pode ter "Spotify"; por exemplo, "Meu deck").
3. Em **Redirect URIs** cadastre exatamente `http://127.0.0.1:8898/callback` (com `127.0.0.1`; `localhost` não é aceito).
4. Em **Which API/SDKs**, marque **Web API**. Salve.
5. Abra o aplicativo e copie o **Client ID** (32 letras e números). **Não** copie nem use o *Client secret*.
6. No Stream Deck ESP, arraste uma ação para um botão, selecione o botão, cole o Client ID, leia e aceite os termos e clique em **Entrar**. Autorize no navegador.

O aplicativo que você criou fica no nível **Personal**: só você e até cinco pessoas que você cadastrar em *User Management*, e o dono precisa ter Premium. Uso pessoal e não comercial.
Não compartilhe o seu Client ID. O login vale **180 dias**; depois o plugin pede para entrar de novo.

## Termos de uso e privacidade
- Uso pessoal e não comercial; software oferecido como está (MIT), sem garantias. Nenhuma garantia é feita em nome da Spotify, e ficam excluídas as garantias implícitas de comercialização, adequação a um fim e não violação sobre a plataforma, o serviço e o conteúdo dela.
- É proibido modificar, criar obras derivadas, descompilar ou fazer engenharia reversa da plataforma, do serviço ou do conteúdo da Spotify, no limite da lei.
- Quem responde pelo plugin são o autor e você (dono do aplicativo cadastrado); a Spotify e outros terceiros não. A Spotify é terceira beneficiária destes termos e pode exigir o cumprimento deles.
- Privacidade: o Client ID e os tokens ficam só neste computador, em `config.json` na pasta do plugin (0600, fora do backup do app). O plugin lê o que está tocando, o aparelho e o volume, suas playlists e se a faixa está curtida; capas e nomes ficam só na memória. Só conversa com os servidores da Spotify. Sem envio ao autor ou a terceiros, sem anúncios, estatísticas ou cookies.
- **Desconectar** (na configuração do botão) apaga tudo na hora; apagar o plugin também. Para retirar a permissão na conta: <https://www.spotify.com/account/apps/>. Dúvidas: issue no repositório.

## Limites
- Os comandos valem para o aparelho ativo; sem nenhum tocando, abra o player antes. Alguns aparelhos não deixam mudar o volume.
- A leitura do estado é a cada 5 s tocando e 15 s parado, só com botão visível. Se a Spotify pedir para esperar (erro 429), o plugin espera o tempo pedido.
- A Spotify muda as regras e a API com frequência; releia os [Developer Terms](https://developer.spotify.com/terms) e a [Developer Policy](https://developer.spotify.com/policy).

Testes: `cd node && npm run test:tocador` (servidor falso no lugar da Spotify).
Licença do código: MIT ([LICENSE](LICENSE)). O ícone da Spotify não está sob essa licença ([resources/LOGO.md](resources/LOGO.md)).
