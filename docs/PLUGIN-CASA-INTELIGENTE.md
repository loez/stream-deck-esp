# Plugin Casa Inteligente (Tuya / Smart Life)

[English](en/SMART-HOME-PLUGIN.md) · Código: [`plugins-proprios/casa-inteligente-tuya.deckplugin`](../plugins-proprios/casa-inteligente-tuya.deckplugin)

Controla ar-condicionado, tomadas e TV/decodificador por infravermelho (IR) que já estão no seu app **Smart Life** ou **Tuya Smart**, pela **Tuya Cloud do seu próprio projeto** e, opcionalmente, pela [rede local](#controle-local-rede). É um projeto **compatível, não oficial**: a Tuya não o faz, revisa nem endossa.

> **Situação dos testes:** testado com ar Wi-Fi e tomada Wi-Fi pela rede local, com conta e aparelhos reais (macOS e MiraBox N4 Pro, 01/01/2027). Infravermelho, Windows e Linux: não testado. O restante só em testes automáticos, com nuvem e aparelho **falsos**. O passo a passo abaixo foi conferido na documentação disponível em 30/12/2026; os nomes de menus do painel da Tuya podem ter mudado.

## Antes de começar: termos e limites

- Você cria **o seu** projeto na Tuya e usa **as suas** chaves. O plugin não leva chave nenhuma.
- O plano gratuito (**Trial Edition**) é, nas palavras da tabela de preços, só para desenvolvedor individual ou depuração: **uso comercial é proibido**. Em uma empresa, contrate um plano pago.
- Cotas do Trial na tabela [Pricing, versão 20260728](https://images.tuyacn.com/goat/pdf/01KYM552DM60A2RF4324QS7633/Pricing_Tuya%20Developer%20Platform_Tuya%20Developer%20Platform.pdf): cerca de **26 mil chamadas de API** e 68 mil mensagens por mês, 1 data center, até 50 aparelhos (10 controláveis). Passou da cota, o serviço para até o mês seguinte.
- No [contrato de desenvolvedor](https://security.console.tuya.com/auth/policies/service) não encontramos cláusula específica sobre este tipo de uso pessoal ou sobre programas próprios usando as chaves; ele pede que a conta seja mantida em sigilo. Isso não é parecer jurídico: leia os termos.

**Quanto o plugin gasta:** cada toque é 1 chamada (às vezes 2). A leitura em segundo plano só consulta aparelhos com botão na página em exibição: a cada 10 minutos (padrão) são cerca de 4.300 chamadas por mês **por aparelho**; a cada 1 minuto, cerca de 43.000, o que já estoura o Trial. Ajuste na tela do botão.

## 1. Deixe os aparelhos no app do celular

Instale o **Smart Life** ou o **Tuya Smart**, crie a conta e adicione os aparelhos. Para TV e ar por IR você precisa de um emissor IR compatível com Tuya e de criar o "controle remoto" dele no app; teste pelo app antes.

Anote a **região da conta**: no app, **Eu > Configurações > Conta e segurança > Região** (nomes podem variar).

## 2. Crie o projeto na Tuya Cloud

1. Crie uma conta em <https://iot.tuya.com> (é a conta de desenvolvedor; pode ser diferente da conta do app).
2. **Cloud > Project Management > Create Cloud Project**.
3. Preencha nome e descrição; em *Development Method* escolha **Smart Home**.
4. Em **Data Center**, escolha o da região da sua conta do app (veja abaixo).
5. Na janela **Authorize API Services**, mantenha as APIs já marcadas e clique em **Authorize**.

Referências: [Platform configuration (GitHub da Tuya)](https://raw.githubusercontent.com/tuya/tuya-home-assistant/main/docs/platform_configuration.md) e [Quick start](https://developer.tuya.com/en/docs/iot/quick-start1?id=K95ztz9u9t89n) (arquivado).

### Qual data center?

A tabela oficial está em [App accounts and data centers](https://developer.tuya.com/en/docs/iot/oem-app-data-center-distributed?id=Kafi0ku9l07qb). **Brasil:** ela hoje indica **América (Leste)**, mas essa mudança (25/11/2025) vale para cadastros novos; contas antigas continuam onde estavam, normalmente **América (Oeste)**. Não conseguimos confirmar a regra para contas do Smart Life/Tuya Smart. Se a lista de aparelhos vier vazia, habilite o outro data center no projeto e escolha-o no plugin.

| No plugin | Endereço da API |
|---|---|
| América (Oeste) | `openapi.tuyaus.com` |
| América (Leste) | `openapi-ueaz.tuyaus.com` |
| Europa Central | `openapi.tuyaeu.com` |
| Europa Ocidental | `openapi-weaz.tuyaeu.com` |
| Índia | `openapi.tuyain.com` |
| Singapura | `openapi-sg.iotbing.com` |
| China | `openapi.tuyacn.com` |

([lista oficial](https://developer.tuya.com/en/docs/iot/api-request?id=Ka4a8uuo1j4t4))

## 3. Vincule o app ao projeto (QR)

1. No projeto: **Devices > Link Tuya App Account** (ou **Link App Account**) **> Add App Account**. Aparece um QR code.
2. No celular, abra o Smart Life/Tuya Smart e use o leitor de QR do próprio app (normalmente um ícone no topo da tela inicial ou da tela **Eu**).
3. Confirme no celular. Os aparelhos aparecem na aba **Devices**.

## 4. Confira as APIs

Em **Service API** do projeto (ou **Cloud > Cloud Services**, botão **Go to Authorize**), deixe autorizadas:

- **IoT Core**
- **Authorization Token Management**
- **Smart Home Basic Service**, se aparecer na sua conta
- para TV/ar por IR: **IR Control Hub Open Service**

Os nomes variam entre contas e épocas. **Não confirmado:** se o serviço de IR é mesmo obrigatório para este plugin (ele usa só os comandos comuns de aparelho); ative-o se os botões de IR responderem com erro de permissão.

## 5. Pegue o Client ID e o Client Secret

Aba **Overview** do projeto, bloco **Authorization Key**: **Access ID/Client ID** e **Access Secret/Client Secret**. Trate o Secret como senha: não poste em print, issue ou chat.

## 6. Instale e configure o plugin

1. No app: **Configurações > Plugins de Terceiros > Instalar do GitHub**, com `https://github.com/loez/stream-deck-esp/tree/main/plugins-proprios/casa-inteligente-tuya.deckplugin`.
2. Arraste uma ação para um botão e abra a tela dele.
3. Escolha o data center, cole o Client ID e o Secret e clique em **Salvar e buscar aparelhos**.
4. Escolha o aparelho em cada botão.

As chaves ficam na pasta de dados do app, num arquivo que só o seu usuário lê (permissões 0600 no macOS e Linux; no Windows vale a proteção da pasta do usuário), **sem criptografia**. Elas não entram no backup do app, não voltam para a tela e não são escritas no log.

### Escala dos valores

Alguns aparelhos informam temperatura ou consumo multiplicados (por exemplo, 240 para 24 °C). O plugin lê a especificação de cada ar Wi-Fi e tomada (uma chamada por aparelho, guardada depois) e aplica a mesma escala na nuvem e na rede local; o knob para nos limites do aparelho. Se a especificação não puder ser lida, os valores seguem como a nuvem os manda.

### Códigos do ar-condicionado e do IR

Você normalmente não precisa deles: o plugin lista os aparelhos, reconhece a categoria e usa os códigos padrão.

| Aparelho (categoria Tuya) | Códigos usados |
|---|---|
| Ar Wi-Fi (`kt`) | `switch`, `temp_set`, `mode`, `fan_speed_enum` ou `fan`, `swing` / `gear_vertical` / `switch_horizontal`, `display` |
| Ar por IR (`infrared_ac`) | `switch`, `temp`, `mode`, `fan` (16 a 30 °C, sem oscilação) |
| Tomada/interruptor (`cz`, `pc`, `kg`, `tdq`) | `switch_1` ou `switch`, `countdown_1`, `cur_power` |
| TV/decodificador por IR (`infrared_tv`, `infrared_stb`) | `switch`, `volume`, `channel`, `direction`, `option` |

Para ver o que o **seu** aparelho aceita: no painel, **Cloud > API Explorer** (ou a aba **Devices** do projeto, "Debug Device"), consulte as funções do aparelho (caminho do painel não confirmado) com `GET /v1.0/devices/{device_id}/functions`. Se o aparelho não aparecer na lista do plugin, digite o ID dele (aba **Devices**) no campo manual.

Infravermelho é mão única: a TV não informa estado, e o botão Power alterna.

## Ações

Ar: liga/desliga, temperatura +1 e -1, knob de temperatura, preset, temperatura ajustada, modo, velocidade do vento, oscilação. Tomada: liga/desliga, timer. TV (IR): liga/desliga, volume, canal, tecla do controle.

As teclas usam imagens por estado (liga/desliga, modo, velocidade, temperatura de 16 a 30 °C), as mesmas da extensão original; sem configuração, sem aparelho ou com erro, mostram o ícone da ação.

"Temperatura atual" mostra a temperatura **ajustada** no aparelho, não a medida no ambiente.

## Controle local (rede)

Desde a versão 2.3.0, o ar Wi-Fi (`kt`) e as tomadas/interruptores Wi-Fi (`cz`, `pc`, `kg`, `tdq`) podem ser controlados direto pela rede da sua casa. **Desligado por padrão.** Testado em ar e tomada Wi-Fi reais; os demais tipos só contra um aparelho falso, escrito a partir do comportamento documentado no [tinytuya](https://github.com/jasonacox/tinytuya). Quem já usava o plugin não precisa reconfigurar nada: botões, ajustes e chaves continuam valendo.

**Como ligar:** na tela de um botão de ar ou tomada, em **Controle local (rede)**, escolha **Ligado**. A conta Tuya Cloud continua necessária: é dela que vêm a lista de aparelhos, a *local key* de cada um e o mapa de comandos.

**Como decide:** vai pela rede local quando o aparelho tem chave, IP e todos os códigos do comando mapeados; senão vai pela nuvem. Se a rede local falhar, o mesmo comando segue pela nuvem (os valores são absolutos, repetir não inverte nada) e, por um minuto, esse aparelho usa direto a nuvem. A tela mostra **local** só depois que a conexão local funcionou de fato; antes disso, **nuvem (motivo)**.

**Ordem e confirmação:** os comandos de um mesmo aparelho saem um por vez, na ordem pedida; se a rede local falhar, os que esperavam na fila vão direto pela nuvem. Nas versões até a 3.3 a confirmação do aparelho pode vir vazia (e qualquer um na rede conseguiria imitá-la), então o plugin confere o resultado numa leitura cifrada; sem isso, repete pela nuvem. Na 3.1, cujas leituras não são cifradas, os comandos tendem a ir também pela nuvem. Desligar o controle local, salvar um ajuste ou "Procurar de novo" cancela o que estava em andamento.

**O que precisa:**

- Computador e aparelho na mesma rede (rede de convidados ou "isolamento de clientes" no roteador impede).
- No macOS, permitir **Rede Local** para o app quando o sistema perguntar.
- A descoberta usa as portas UDP 6666, 6667 e 7000; o comando usa TCP 6668 no aparelho. No macOS o AirPlay costuma ocupar a 7000: informe o IP à mão se um aparelho 3.5 não for achado.
- Muitos aparelhos aceitam **uma conexão por vez**: se o app Smart Life estiver com o aparelho aberto na rede local, o plugin usa a nuvem. O plugin fecha a conexão depois de cerca de 30 segundos parado.

**Ajuste manual (opcional):** IP, versão do protocolo (3.1 a 3.5) e *local key* por aparelho. Um IP fixo no roteador ajuda. A chave digitada vale quando a nuvem não devolve uma; se devolver, a da nuvem a substitui. Se o aparelho for pareado de novo a chave muda, e o plugin tenta buscá-la outra vez (no máximo uma vez a cada 10 minutos).

**Chaves locais:** quem tem a *local key* e está na sua rede controla o aparelho. Elas ficam na configuração global do plugin (o mesmo arquivo das chaves da conta, fora do backup, sem criptografia), só enquanto o controle local está ligado; desligar as apaga. O plugin não as envia para a tela nem as escreve no log. **Ressalva:** o app repassa a configuração global do plugin às telas de configuração abertas do próprio plugin; a tela não usa nem mostra esses valores.

**Ficam de fora:** infravermelho (ar, TV e decodificador por IR), sempre pela nuvem; aparelhos atrás de um hub (Zigbee/Bluetooth); e o login por QR.

## Renovar o plano

Quando o período do IoT Core vence, os botões passam a mostrar **PLANO** (erro 28841002). No painel: **Cloud > Cloud Services > IoT Core > View Details** e procure **Extend Trial Period** (ou renovar/assinar). A pergunta frequente da tabela de preços diz que depois de um ano é preciso pagar a renovação; relatos da comunidade descrevem um teste inicial de 1 mês, prorrogável por 1, 3 ou 6 meses ([tinytuya #736](https://github.com/jasonacox/tinytuya/issues/736), [tuya-home-assistant #804](https://github.com/tuya/tuya-home-assistant/issues/804)). **Não confirmado** na documentação oficial: confira no seu painel a data de vencimento.

## Erros comuns

| No botão ou aviso | Causa provável |
|---|---|
| `E1004`, assinatura recusada | Secret errado ou colado com espaço |
| `E1013` | relógio do computador errado |
| `E1106`, sem permissão | app não vinculado, data center errado ou aparelho de outra conta |
| `E1114` / `E2007` | o projeto restringe IP, ou data center errado para o seu IP |
| `PLANO` (28841002) | plano IoT Core vencido |
| `E2884110` (28841101 / 28841105) | API não assinada ou projeto sem autorização |
| Lista de aparelhos vazia | falta o vínculo do app (passo 3) ou data center errado |
| `REDE` | sem internet, ou firewall bloqueando |

[Códigos de erro oficiais](https://developer.tuya.com/en/docs/iot/error-code?id=K989ruxx88swc)

## Se você usava o plugin antigo "Smart Life" (feito para o Ulanzi Studio)

O identificador e os nomes das ações foram mantidos, então **instalar este por cima atualiza no lugar**: os botões de ar, tomada e TV continuam com o mesmo aparelho.

1. Antes: **Exportar backup** no app e **copie a pasta do plugin antigo** (no macOS: `~/Library/Application Support/Stream Deck ESP/plugins/`).
2. Instale pelo endereço acima ou arraste um `.zip` da pasta. O app pede confirmação porque o plugin antigo guarda segredos e a versão nova vem de outra origem.
3. Na primeira execução as chaves antigas (`config.json` ou salvas nos botões) passam para a configuração protegida, e os segredos saem das configurações dos botões. O intervalo de leitura antigo **não** é copiado (o padrão novo poupa a cota).
4. **Não use "Apagar"** no plugin antigo: isso limpa todos os botões dele.
5. Para voltar atrás: feche o app e devolva a pasta copiada.

Observações: os botões do **projetor JMGO** saíram daqui para um [plugin próprio](PLUGIN-PROJETOR-JMGO.md); os antigos ficam na grade sem fazer nada até você trocá-los. Nenhum botão herda configuração pela posição. O `config.json` antigo continua na pasta (com o Secret) para permitir a volta; apague-o quando não precisar mais. Backups do app feitos **antes** da atualização podem conter o Secret, porque o plugin antigo o salvava nos botões: guarde-os com cuidado ou apague-os, e considere gerar um novo Secret no painel da Tuya.
