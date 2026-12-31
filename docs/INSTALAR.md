# Instalar o Stream Deck ESP (sem assinatura da Apple)

*[English](en/INSTALL.md)*

Os pacotes vêm da página **Releases** do GitHub (um por sistema; Mac tem Apple Silicon e Intel).

## macOS
O app não é assinado nem notarizado pela Apple (isso exige a conta paga). O macOS marca o que vem da internet como "quarentena" e,
sem notarização, mostra "app danificado" ou "desenvolvedor não identificado". Duas formas de liberar, uma vez só:

0. **Instalador `.dmg` (recomendado):** abra o `.dmg`, arraste o app para Applications e dê dois cliques em "Liberar app (rodar depois de arrastar).command" (tira a quarentena). Se o macOS recusar o .command, use a opção 1.
1. **Terminal:**
   ```
   unzip Stream-Deck-ESP-*-mac-*.zip -d /Applications
   xattr -dr com.apple.quarantine "/Applications/Stream Deck ESP.app"
   open "/Applications/Stream Deck ESP.app"
   ```
2. **Pela interface:** abra o app (vai falhar), depois Ajustes do Sistema > Privacidade e Segurança > "Abrir mesmo assim".

Quem compila no próprio Mac (`cd app && npm run dist`) não passa por isso: o que você gera não tem quarentena.
Na primeira vez que um botão mandar atalho/texto, conceda **Acessibilidade** e **Automação** ao app.

## Windows
Extraia o zip e abra `Stream Deck ESP.exe`. O SmartScreen pode avisar (app sem assinatura): "Mais informações" > "Executar assim mesmo".
O firewall pergunta uma vez pela rede privada: permita (a placa precisa).

## Linux
`tar xzf Stream-Deck-ESP-*-linux-*.tar.gz` e rode `Stream Deck ESP`. Dependências: ver `PLATAFORMAS.md`.
Para abrir automaticamente no login (iniciando oculto na bandeja com `--hidden`), marque **Abrir ao iniciar o sistema** no menu da bandeja — isso grava `~/.config/autostart/stream-deck-esp.desktop` e atualiza o caminho sozinho se você mover a pasta do app.

## Atualizações
O app avisa quando sai uma versão nova e atualiza **com um clique** (no menu do ícone ou no aviso da página). Nada é instalado sem o clique.

- **De onde vem:** a última Release pública do projeto no GitHub. O app consulta ao abrir e a cada 6 horas; sem internet, não diz nada. A consulta não leva chave, conta nem identificador seu (o GitHub vê o seu endereço IP, como em qualquer acesso).
- **Desligar:** desmarque **Verificar atualizações automaticamente** no menu do ícone ou em Configurações > Placa e tela. **Verificar atualizações** continua funcionando quando você pedir.
- **O que é conferido:** só vale o pacote do próprio repositório, por HTTPS, com o mesmo SHA-256 que o GitHub publica para o arquivo (sem isso o app não instala). No Mac, a assinatura do app baixado também é conferida.
- **Como troca:** o pacote é preparado numa pasta temporária ao lado do app; o app fecha, a versão atual é guardada, a nova vai para o lugar e o app abre de novo. Se algo falhar, a versão anterior volta. Botões, perfis e ajustes ficam na pasta de dados e não são tocados.
- **Quando só avisa** (e abre a página da versão): sem permissão de escrita na pasta do app, app rodando pelo código-fonte, pasta com arquivos que não são do app (no Windows e no Linux, deixe o app numa pasta só dele), app aberto direto do `.dmg`, ou Linux com o `chrome-sandbox` ajustado como root.
- **macOS:** como os pacotes não têm assinatura de desenvolvedor da Apple, o sistema pode pedir de novo as permissões (Acessibilidade, Automação) depois de atualizar.

A atualização com um clique existe a partir da **1.12.0**: quem está na 1.11.1 ou anterior **baixa esta versão à mão** uma vez, pela página de Releases, e substitui o app (botões e ajustes ficam na pasta de dados). No Mac, depois disso o sistema pode pedir as permissões de novo.

Conferido pelo autor em 31/12/2026, no macOS e no Windows, com um servidor de releases de teste. A atualização a partir de uma Release de verdade do GitHub (da 1.11.1 para a 1.12.0) foi conferida no macOS. **Ainda não testado:** com uma Release de verdade no Windows, e no Linux de mesa.

## Outras contas do mesmo computador
A página de configuração só abre para a conta do sistema que roda o app. De outra conta, o navegador mostra um campo para a chave: é o conteúdo do arquivo `owner-key`, na pasta de dados (menu do ícone > **Mostrar a pasta de dados**, na conta dona). Detalhes e limites: [SECURITY.md](../SECURITY.md#local-accounts).

## Outro programa na mesma porta
O app usa a porta **8765**. Se outro programa também a usar, `localhost:8765` no navegador pode abrir esse programa em vez do app (aparece, por exemplo, "Upgrade Required"). O app avisa e deixa um item no menu do ícone. Use `http://127.0.0.1:8765` ou mude a porta do outro programa. Caso comum: o servidor WebSocket do **OBS** (Ferramentas > Configurações do servidor WebSocket), cuja porta padrão é 4455, ou um plugin do OBS de outro fabricante (os da MiraBox e da Ulanzi, instalados pelos programas deles); para o nosso plugin do OBS eles não são necessários. Se o outro programa abrir antes, o app não consegue iniciar: ele avisa e oferece **Tentar de novo** depois que a porta for liberada.

## MiraBox N4 Pro
O suporte vem nos pacotes das Releases a partir da v1.4.0: instale como acima, **feche o programa oficial (Stream Dock)** e conecte o N4 pelo cabo; ele aparece sozinho na página de configuração. Não é preciso gravar firmware nem parear. Detalhes: [N4PRO.md](N4PRO.md).

## Ulanzi D200 / D200H
O suporte vem nos pacotes das Releases a partir da v1.6.0 (experimental; D200H testado no macOS e D200 testado por um colaborador no Linux — Manjaro / KDE Plasma Wayland): instale como acima, **feche o Ulanzi Studio** (e desative o início automático dele) e conecte o aparelho pelo cabo; ele aparece na página de configuração, e você o escolhe no topo. Não é preciso gravar firmware, parear nem instalar o Ulanzi Studio. Detalhes: [D200.md](D200.md).

## Linux: permissão USB para o N4 Pro e o D200
Por padrão o Linux só deixa o administrador (root) abrir diretamente um aparelho USB desse tipo. A regra udev libera esse aparelho específico para o usuário logado. Sem ela o app enxerga o aparelho, mas não consegue abri-lo. É uma vez só; depois, desconecte e conecte o cabo. No macOS e no Windows não há esse passo. Rode só o bloco do seu aparelho.

```bash
curl -LO https://raw.githubusercontent.com/loez/stream-deck-esp/main/tools/99-mirabox.rules
sudo cp 99-mirabox.rules /etc/udev/rules.d/
sudo udevadm control --reload-rules && sudo udevadm trigger
```

```bash
curl -LO https://raw.githubusercontent.com/loez/stream-deck-esp/main/tools/70-ulanzi-d200.rules
sudo cp 70-ulanzi-d200.rules /etc/udev/rules.d/
sudo udevadm control --reload-rules && sudo udevadm trigger
```

Para compilar a partir do código:
```bash
git clone https://github.com/loez/stream-deck-esp && cd stream-deck-esp
(cd node && npm ci) && cd app && npm ci && npm run dist
```
O app fica em `app/dist/`.

## Gerar os pacotes
- **Publicar:** envie para a `main`. O workflow `release` roda o `ci`, calcula a versão pelos commits desde a última tag (`fix:` = patch, `feat:` = minor, `!` ou `BREAKING CHANGE` = major), cria a tag e a Release com os pacotes de Windows e Linux, e depois anexa o firmware e o pacote do Mac Intel. Não crie tag à mão. O do Mac Apple Silicon é gerado num Mac com `tools/mac-local.sh vX.Y.Z`. Se o `ci` falhar, nada é publicado.
  Teste sem publicar: Actions > release > Run workflow (os pacotes ficam como artefatos por 14 dias).
- **Só no seu Mac:** `cd app && npm run release` (gera `dist/Stream-Deck-ESP-<versão>-mac-arm64.zip`).

## Seletor de aparelhos
A partir da v1.9.0. No topo da página de configuração aparecem só os aparelhos **ligados** e os que têm **algo montado** por você (botões, páginas ou perfis; estes ficam com o indicador apagado quando desligados). A página inicial vazia, os knobs de fábrica do N4 e o "Início" que a barra fixa ganha sozinha não contam. Com um aparelho só, o seletor some. A placa ESP aparece quando fala com o computador (ou enquanto o pareamento está aberto); para parear uma estando em outro aparelho, abra o indicador de conexão no topo e clique em **Parear placa ESP**.
