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
- **Publicar (todas as plataformas):** `git tag v1.0.0 && git push origin v1.0.0` — o workflow `release` compila nos 4 runners, roda `typecheck` e `test:ci` (menos no Mac Intel), confere que o firmware das duas placas compila, cria a Release e anexa o firmware da placa. Se algo falhar, nada é publicado.
  Teste sem publicar: Actions > release > Run workflow (os pacotes ficam como artefatos por 14 dias).
- **Só no seu Mac:** `cd app && npm run release` (gera `dist/Stream-Deck-ESP-<versão>-mac-arm64.zip`).

## Seletor de aparelhos
A partir da versão seguinte à v1.8.0. No topo da página de configuração aparecem só os aparelhos **ligados** e os que têm **algo montado** por você (botões, páginas ou perfis; estes ficam com o indicador apagado quando desligados). A página inicial vazia, os knobs de fábrica do N4 e o "Início" que a barra fixa ganha sozinha não contam. Com um aparelho só, o seletor some. A placa ESP aparece quando fala com o computador (ou enquanto o pareamento está aberto); para parear uma estando em outro aparelho, abra o indicador de conexão no topo e clique em **Parear placa ESP**.
