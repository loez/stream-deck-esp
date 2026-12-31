# Docker e portas

*[English](README.en.md)*

Mostra contêineres e projetos Compose com o estado ao vivo, inicia ou para o que você escolher e avisa quando uma porta do seu computador para de atender. Projeto não oficial, sem relação com a Docker, Inc.

| Botão | O que faz | O que mostra |
|---|---|---|
| Docker: contêiner | um contêiner ou um projeto Compose escolhido na tecla. Parado: um toque inicia. Rodando: **toque duas vezes** (em até 5 s) para parar | rodando, iniciando, com falha (healthcheck), reiniciando, pausado, parado, parte do projeto (`1/3`) |
| Docker: lista | percorre contêineres, projetos ou os dois. Knob: girar percorre, apertar pula para o próximo com problema ou parado. Tecla: cada toque mostra o próximo | o estado do item e a posição (`2/7`) |
| Porta no ar | verifica a cada 2 s se uma porta TCP local atende (127.0.0.1 ou ::1). O toque confere na hora | no ar, fora, **caiu** (fundo vermelho piscando, até voltar ou até você tocar) |

- Só o contêiner (ou projeto) escolhido na tecla é afetado, com `docker start`, `docker stop` e `docker unpause`. O plugin nunca remove, recria nem altera contêineres. A lista não inicia nem para nada.
- Num projeto Compose, se **qualquer** contêiner dele estiver rodando, o toque pede para **parar**; só com tudo parado ele inicia. A ordem de `depends_on` não é seguida ao iniciar.
- A porta é apenas testada: nenhum processo é encerrado.
- O aviso de queda aparece na própria tecla; o app não mostra notificação em outra página. A queda é percebida mesmo com a página fora da placa, e a tecla está vermelha quando você voltar.
- Feito para a JC1060P470C (7"), a ES3C28P (3,5"), o MiraBox N4 Pro e o Ulanzi D200/D200H (conferido só no N4 Pro, veja Testes). Onde não há knob, tudo é feito pelas teclas.

## Instalar
No app: **Configurações > Plugins de Terceiros > Instalar do GitHub** e cole:

```
https://github.com/loez/stream-deck-esp/tree/main/plugins-proprios/docker.deckplugin
```

## Configurar
Arraste um botão do plugin para a grade (a lista também pode ir num knob). Em **contêiner**, escolha o contêiner ou projeto; em **porta**, digite o número. Para o nome aparecer como texto da placa, marque "mostrar na placa o texto que o plugin envia".

O plugin procura o `docker` nos locais de instalação do Docker Desktop, OrbStack, Rancher Desktop, Homebrew e do sistema, e depois no `PATH`. Ele usa o contexto Docker atual do seu usuário. Variáveis definidas só no terminal (como `DOCKER_HOST`) não chegam ao app aberto pelo menu do sistema.

## Avisos na tecla
| Na tecla | Significa | O que fazer |
|---|---|---|
| SEM DOCKER | o `docker` não foi encontrado | instale o Docker |
| PARADO / DOCKER | o serviço do Docker não responde | abra o Docker; o botão volta sozinho |
| SEM ACESSO | sem permissão (comum no Linux) | entre no grupo `docker` e abra a sessão de novo |
| NÃO EXISTE | o contêiner escolhido foi removido ou renomeado | escolha outro |
| FALHOU | o Docker recusou o start/stop | veja o log do plugin na tela de Plugins |

## Testes
Conferido pelo autor em 31/12/2026, no macOS, no MiraBox N4 Pro (inclui o aviso de porta). Há também testes automáticos com um Docker falso e portas temporárias (`node node/test/plugin-docker.ts`). **Ainda não testado:** D200H, ESP32, Windows e Linux.
