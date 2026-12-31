# API local, linha de comando e MCP

Para automatizar o deck a partir de scripts ou de um assistente com suporte a MCP. Tudo roda **no próprio computador** e precisa do app aberto. A página de configuração e as rotas locais sem token só atendem a conta do sistema que roda o app; outra conta precisa da chave do arquivo `owner-key` ([SECURITY.md](../SECURITY.md)). A API `/api/v1` abaixo usa só o token dela.

## Token
Ao iniciar, o app cria o arquivo `api-key` na pasta de dados, legível só pelo seu usuário. A CLI e o servidor MCP o leem sozinhos (app instalado, ou `data/` do repositório). Para outra pasta use `DECK_DATA`; `DECK_TOKEN` passa o token direto e `DECK_PORT` muda a porta (8765). Para trocar o token, apague o arquivo e reinicie o app.

> A CLI e o servidor MCP mandam o token a quem estiver atendendo na porta (`127.0.0.1:8765`), sem conferir quem é. Use-os com o app aberto; veja [SECURITY.md](../SECURITY.md#local-api-cli-and-mcp).

## O que dá para fazer
Consultar aparelhos e páginas, mostrar uma página, tocar um botão já configurado e ligar, apagar ou ajustar o brilho da tela.

O que **não** dá: criar ou editar botões, tocar botões que executam comando (ou abrem programas e scripts), ligar a permissão de comandos, instalar plugins ou ler segredos. Com o computador bloqueado, o toque é recusado quando essa opção está ligada.

## Linha de comando
Precisa do Node 22.18 ou mais novo e do repositório clonado (não usa dependências).

```bash
node node/src/cli.ts status
node node/src/cli.ts pages --device n4
node node/src/cli.ts page Principal
node node/src/cli.ts press 0 --page Principal        # --hold = segurar
node node/src/cli.ts display off                     # on, off, toggle, up, down
node node/src/cli.ts display set 40
```
`slot` é a posição do botão na página, como `pages` informa. `--device` aceita `esp` (padrão), `n4` e `d200`; nos dois últimos `display` só aceita `set`.

## MCP
Servidor por stdio, com as ferramentas `deck_status`, `deck_pages`, `deck_switch_page`, `deck_press` e `deck_display`. No Claude Code:

```bash
claude mcp add stream-deck -- node /caminho/do/repositorio/node/src/mcp.ts
```

## HTTP
`http://127.0.0.1:8765/api/v1/...` com `Authorization: Bearer <token>`. Pedidos vindos de navegador (com `Origin`) são recusados.

| Rota | Corpo |
|---|---|
| `GET status` | |
| `GET pages?device=` | |
| `POST page` | `{"device":"esp","page":"Principal"}` (nome ou número) |
| `POST press` | `{"page":1,"slot":0,"hold":false}` (`page` omitida = a atual) |
| `POST display` | `{"op":"set","value":40}` |

Erros: `401` token ausente ou errado · `403` pedido de fora, de navegador ou botão que executa comando · `404` aparelho, página ou botão inexistente · `423` computador bloqueado. O brilho da ESP vai de 10 a 100, em passos de 10.
