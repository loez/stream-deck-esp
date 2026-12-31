# GitHub

*[English](README.en.md)*

Teclas com o que está esperando por você no GitHub e o status dos seus workflows. **Só leitura:** o plugin só faz consultas. Projeto não oficial, sem relação com o GitHub.

| Botão | O que mostra | Tocar |
|---|---|---|
| Revisões pedidas | quantos PRs abertos esperam sua revisão (inclui pedidos aos seus times) | abre a lista no navegador |
| Meus PRs | quantos PRs seus estão abertos | abre a lista |
| Notificações | quantas notificações não lidas (`50+` quando há mais) | abre a caixa de notificações |
| Workflow | a última execução: passou, falhou, rodando, na fila ou parado | abre essa execução |
| Próximo item | percorre uma das quatro listas | (avança) |

## Percorrer a lista
- **Com knob (MiraBox N4 Pro):** coloque um dos quatro primeiros botões no knob. **Girar** percorre os itens; **apertar** abre o item mostrado.
- **Sem knob (Ulanzi D200H, ESP32 de 3,5" e 7", ou nas teclas do N4):** use a tecla **Próximo item**, escolhendo a mesma lista (no workflow, o mesmo repositório, arquivo e ramo). Cada toque avança um item; **tocar a tecla da lista abre o item** que está escolhido. Deixe as duas na mesma página.

Parado por 15 segundos, ou depois de abrir um item, o botão volta ao número. As listas trazem até 30 PRs, 50 notificações ou 10 execuções. Só são abertos endereços `https://github.com/`. Abrir uma notificação por aqui não a marca como lida.

## Instalar
No app: **Configurações > Plugins de Terceiros > Instalar do GitHub** e cole:

```
https://github.com/loez/stream-deck-esp/tree/main/plugins-proprios/github.deckplugin
```

## Login
**Jeito mais fácil:** ter o [GitHub CLI](https://cli.github.com) logado neste computador (`gh auth login`). O plugin pede o token ao `gh` e o guarda só na memória. O `gh` é procurado nos lugares usuais de cada sistema, mesmo quando o app é aberto pelo Finder ou pelo menu. Repare que o login do `gh` costuma ter permissão de escrita; o plugin só lê.

**Token próprio (opcional):** na tela do botão, cole um token de acesso pessoal. Ele fica em `config.json` na pasta do plugin (no macOS e Linux, legível só pelo seu usuário; no Windows, protegido pelas permissões da sua pasta de usuário), nunca vai para o log, não volta para a tela e não entra no backup. O token salvo vale no lugar do `gh`.

| Tipo de token | PRs e workflows | Notificações |
|---|---|---|
| **Fine-grained, só leitura** (Pull requests: read, Actions: read) | sim, nos repositórios liberados para ele | **não** (o GitHub não aceita esse tipo nas notificações) |
| **Clássico** com `notifications` | só repositórios públicos | sim |
| **Clássico** com `repo` | sim, inclusive privados | sim; esse escopo também dá **escrita** |

## Limites do GitHub
Cada lista é consultada uma vez por minuto (o workflow em andamento, a cada 30 segundos), só enquanto há um botão dela numa página visível. Os pedidos vão um por vez, com ETag nas notificações e nos workflows (o "nada mudou" não gasta a cota; a busca de PRs não oferece ETag e usa 2 das 30 buscas por minuto), respeitando `X-Poll-Interval`, `Retry-After` e o fim da cota.

## O que aparece na tecla
| Na tecla | Significa |
|---|---|
| SEM LOGIN | não há token salvo nem `gh` logado |
| TOKEN? | o GitHub recusou o token |
| SEM ACESSO | o token não tem permissão para isso (ex.: fine-grained em notificações) |
| REPO? | falta o repositório, ou ele/o workflow não existe para este login |
| LIMITE | limite da API; o plugin espera e volta sozinho |
| OFFLINE / ERRO | sem conexão ou erro do GitHub; o último número, se houver, continua na tecla em cinza |

## Testado em
Conferido pelo autor em 31/12/2026, no macOS, no MiraBox N4 Pro. Há também testes automáticos com uma API e um `gh` falsos (`node test/plugin-github.ts`, na pasta `node`). **Ainda não testado:** D200H, ESP32, Windows e Linux.

## Referências
API REST do GitHub: [busca](https://docs.github.com/en/rest/search/search), [notificações](https://docs.github.com/en/rest/activity/notifications), [execuções de workflow](https://docs.github.com/en/rest/actions/workflow-runs), [boas práticas](https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api).
