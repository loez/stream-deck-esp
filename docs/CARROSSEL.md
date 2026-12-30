# Carrossel (várias telas num botão só)

🇺🇸 [English](en/CAROUSEL.md)

Um botão pode alternar entre **2 a 8** widgets (Relógio, Clima, Tocando agora, Notificações), leituras do Monitor de Recursos e ações de plugin. É opcional: sem carrossel nada muda.

## Como criar
Selecione um botão que já tem um widget, o monitor ou um plugin e use o bloco **Carrossel (opcional)**: **+ Adicionar item** ou arraste da biblioteca. Na lista: clique para editar o item, arraste (ou Alt+↑/↓) para mudar a ordem, ✕ para tirar. Cada item tem o próprio título e, se for plugin, a própria tela de configuração (a mesma ação pode aparecer duas vezes, com ajustes diferentes). Pôr, tirar e reordenar salva na hora; título, opções e forma de troca são salvos no botão **Salvar**.

Não há imagem, ícone ou cor próprios num carrossel (cada item desenha a sua tela); a imagem de fundo continua valendo onde existe. Pontinhos no botão mostram qual item está visível. Atalhos, apps e outras ações **não** entram: para alterná-los use "Várias ações (Alternar)".

## Trocar de item
| Opção | Tocar | Segurar (cerca de meio segundo) |
|---|---|---|
| Ao tocar (padrão) | próximo item | executa a ação do item visível |
| Ao segurar | executa a ação do item visível | próximo item |
| Só sozinho | executa a ação do item visível | executa a ação do item visível |

"Trocar sozinho a cada X segundos" (mínimo 5) pode ser ligado junto, e é obrigatório em "Só sozinho". Só conta na página que o aparelho está mostrando e nunca com a tecla apertada. Item de plugin desinstalado ou com falha é pulado e continua guardado. Nas placas ESP, que consultam o computador de tempos em tempos, um toque logo após a troca automática (antes de a imagem nova chegar à tela, ou até meio segundo depois) executa o item que você ainda estava vendo.

Em "Ao tocar", segurar manda ao plugin um toque completo: o "segurar" próprio do plugin não acontece.

## Aparelhos
- **Placa ESP:** em qualquer botão, inclusive juntado; não precisa de firmware novo. No [modo autônomo](MODO-AUTONOMO.md) aparece só o item 1.
- **MiraBox N4 Pro:** teclas e trechos da faixa (não em knobs). A faixa não tem "segurar": um carrossel "Ao segurar" movido para ela passa a trocar ao tocar.
- **Ulanzi D200:** teclas, janela larga e barra fixa.

Testado em aparelho no macOS (pelo autor do projeto: MiraBox N4 Pro, Ulanzi D200H e a placa ESP32-P4 de 7") e no Linux (Manjaro / KDE Plasma Wayland, por um contribuidor: Ulanzi D200, na janela larga com monitor de recursos e plugin nativo).

## Segurança das configurações de plugin
- Trocar, mover, reordenar ou salvar a página não altera as configurações de nenhum item.
- O que for apagado (item, botão, página, pasta, perfil, plugin, importação) vai antes para `lixeira-plugins.jsonl` na pasta de dados (uma linha JSON por item; contém as configurações, inclusive segredos, e só o dono do arquivo lê). A recuperação é manual. Se a lixeira não puder ser escrita, o config anterior é copiado para `config.json.sem-lixeira-<data>` antes de gravar.
- Na primeira execução desta versão é guardada uma cópia única `config.json.antes-carrossel` (por aparelho e perfil em uso).

## Backup e versão anterior
Um backup com carrossel sai na **versão 2**, que as versões anteriores do app recusam (em vez de importar perdendo itens). Voltar para uma versão anterior não apaga o carrossel do `config.json`: ela mostra só o item 1. Atenção: a exportação "sem segredos" de uma versão anterior **não filtra** as configurações dos itens extras; exporte pela versão nova.
