# Perfis por placa

*[English](en/PROFILES.md)*

Um **perfil** é um conjunto de páginas com a sua grade (colunas, linhas e fonte). Cada **tamanho de tela de placa** usa um perfil: a ES3C28P (320x240) e a Guition de 7" (1024x600), por exemplo, podem ter cada uma o seu. Só uma placa fica conectada por vez; quando você troca de placa, o servidor troca de perfil sozinho.

## Como funciona
- **Primeira vez:** a configuração que você já tinha vira o perfil **Principal** e fica ligada à placa que a usava.
- **Placa de outro tamanho conecta:** o servidor monta uma **cópia** do perfil em uso para a grade dela. O original não muda.
  - O que já cabe na grade fica onde está. Nas páginas em que algo não cabe, os botões com conteúdo são **reposicionados em ordem**, nos primeiros espaços livres (botões juntados grandes são reduzidos ao que a grade comporta).
  - O servidor tenta a grade confortável (4x2 na ES3C28P) e, se não bastar, a maior que o tamanho mínimo de dedo permite (por exemplo 4x4).
- **Não coube mesmo assim:** a placa recebe um **perfil vazio** do tamanho dela e a página mostra um aviso com a página, quantos botões ela tem e quantos cabem. Monte os botões nesse perfil (ou apague botões do original e use "Usar nesta placa" de novo).
- **Voltar a uma placa já conhecida** usa o mesmo perfil de antes (não cria outro).

## Gerenciar (Configurações → Perfis)
- **Usar nesta placa:** liga um perfil existente à placa conectada. Se ele é de outro tamanho de tela, vira uma cópia compactada; se não couber, o erro pede para criar um perfil novo.
- **Novo perfil:** vazio, ou cópia de outro (compactada para a placa conectada).
- **Renomear** (edite o nome) e **apagar** (não dá para apagar o perfil em uso nem o último que sobrou).
- Máximo de 12 perfis.

## Backup e importação
- O fundo (imagem, GIF ou vídeo) é de cada perfil: "Todas as páginas" vale para as páginas do perfil em uso. O backup leva os fundos junto.
- As imagens de [fundo por botão](TELA-GRANDE.md#fundo-por-botão) também vão no backup.
- O texto das ações [Executar comando](COMANDOS.md) e o caminho das ações "Abrir arquivo ou pasta" vão no backup, **mesmo sem segredos**. Ao importar, a página lista essas ações e, sem a sua confirmação, elas são removidas.
- **Exportar** salva só o perfil em uso (botões, páginas, imagens e grade) e registra de qual perfil e de qual tela ele veio. Os outros perfis, plugins e o modo autônomo não entram.
- **Importar** encaixa o backup na grade da placa conectada, com a mesma regra dos perfis: o que cabe fica onde está, o resto é reposicionado em ordem. Se **não couber**, a importação é **recusada** (nada muda) e a página mostra quais páginas não couberam e quantos botões elas têm; importe então com a placa do tamanho original conectada.
- Um backup com [carrossel](CARROSSEL.md) sai na versão 2, que as versões anteriores do app recusam.
- Dois modos: **Substituir o perfil em uso** (guarda antes uma cópia dele em `backups/`) ou **Importar como perfil novo** (cria um perfil com o nome do backup e o usa nesta placa).
- Backups feitos antes dos perfis continuam funcionando (só não trazem o nome do perfil).
- **Sem segredos** (padrão) ficam de fora: token do Home Assistant, senha do MQTT, ajustes de plugin e cabeçalhos de webhook com nome de segredo, e usuário/senha ou chaves na URL. O endereço (com o caminho) e o corpo do webhook, o texto de "Digitar texto" e os comandos vão como estão: confira antes de compartilhar.
- Antes de cada importação é guardada uma cópia do perfil em uso, **com segredos**, em `backups/` (ficam as 5 últimas).

## Arquivo corrompido
Se `config.json` ou `profiles.json` não puder ser lido (arquivo truncado, edição à mão), ele é renomeado para `<nome>.corrompido-<data>`, volta a última gravação boa (`<nome>.bak`) e a página avisa. Sem cópia boa, a configuração começa do zero (ou a lista de perfis é refeita pelas pastas em `profiles/`). Enquanto houver um arquivo `.corrompido-*` na pasta de dados, o app não apaga imagens sem uso: depois de recuperar o que precisar, apague-o.

## Detalhes
- Os arquivos: o perfil Principal continua em `config.json` e `settings.json`; os outros ficam em `profiles/<id>/`; a ligação placa→perfil e o perfil ativo ficam em `profiles.json` (tudo na pasta de dados).
- O idioma é do app, não do perfil. Plugins, modo autônomo e tokens são do app inteiro.
- Cópias de perfil copiam as imagens enviadas (cada perfil tem os próprios arquivos).

## MiraBox N4 Pro
O N4 tem páginas, perfis e backup **separados** dos das placas ESP (na subpasta `n4/` da pasta de dados). Escolha **N4 Pro** no alto da página de configuração para mexer neles; nada muda no perfil da placa.

## Copiar e duplicar botões e páginas
- **Botão:** no cabeçalho do painel há **Copiar**, **Duplicar** (numa posição livre da mesma página) e, depois de copiar, **Colar**; num botão vazio aparece "Colar botão copiado". Atalhos: ⌘/Ctrl+C e ⌘/Ctrl+V com o botão selecionado. Destino ocupado pede confirmação e é substituído por inteiro.
- **Página:** no menu da aba, **Duplicar** e **Copiar**; o menu **+** passa a ter "Colar página". Colar vale em outra página, outro perfil e outro aparelho (ESP, N4 Pro, D200).
- Vão junto: título, cor, imagem, fundo, "ao segurar", carrossel, tamanho juntado (quando cabe) e a subpasta com tudo dentro. A cópia é uma fotografia: mudar o original depois não muda o que será colado. Ela fica só na memória (some ao fechar o app).
- Na placa ESP/P4, os botões guardados fora da grade atual (grade reduzida) vão junto e continuam guardados. Colando em outro aparelho, os que não existem nele ficam de fora, com aviso.
- O que o destino não suporta é recusado ou retirado, com aviso: controle deslizante no D200 ou numa tecla do N4, ação de toque num giro de knob, fundo por botão no N4/D200, "ao segurar" em giro/deslize. No N4, copiar um knob copia só o controle selecionado (girar **ou** apertar).
- Ações de plugin ganham uma identificação nova, com as configurações copiadas (um plugin que guarda dados fora delas, por identificação, começa sem eles). "Ir para página" que apontava para uma página que não existe no destino fica sem destino. Apps vinculados à página não são copiados.
- "Executar comando" e "Abrir arquivo ou pasta" colados continuam exigindo a mesma permissão.
