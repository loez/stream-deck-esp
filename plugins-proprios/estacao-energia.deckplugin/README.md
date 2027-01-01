# Estação de Energia (compatível com EcoFlow, não oficial)

*[English](README.en.md)*

Mostra bateria, watts e tempo restante de estações de energia e aciona as saídas pela nuvem, só por HTTPS e MQTT com TLS, sem dependências. Plugin independente: **não é produto da EcoFlow** nem tem o apoio dela.

## O que dá para fazer
Bateria %, watts de entrada e de saída, tempo restante, AC, USB, 12 V, X-Boost, ligar/desligar aparelho (tomada, WAVE, modo ECO da GLACIER), limite de carga, limite de descarga e potência de carga AC. Várias estações: cada botão escolhe a sua. No N4 Pro, os três ajustes aceitam knob: gire para escolher, aperte para aplicar (girar não envia nada).

## Segurança
- **Desligar pede um segundo toque em até 3 s**, mostrando os watts. Ligar vale no primeiro toque.
- Subir o limite de descarga até a carga atual (ou mais) também pede o segundo toque.
- Sem leitura do estado, ou com o aparelho offline, **nada é enviado**. Nenhum comando é repetido sozinho; depois do envio o plugin relê o estado e avisa se não confirmar.
- **Sequências, carrossel e ações múltiplas também acionam o aparelho** (o app não informa ao plugin de onde veio o toque).
- A consulta só acontece com botão visível (mínimo de 10 s, com recuo em erro).
- Não dependa deste plugin para nada crítico (equipamento médico, por exemplo).

## Escolha o modo
| | Chaves de desenvolvedor (oficial) | E-mail e senha (não oficial) |
|---|---|---|
| API | pública da EcoFlow | a do aplicativo |
| Precisa | aprovação em developer.ecoflow.com | a conta do aplicativo |
| Riscos | termos de uso pessoal | pode parar a qualquer momento, **a conta pode ser bloqueada** e pode contrariar os termos |
| Aparelhos | descobertos sozinhos | você digita o número de série e escolhe o modelo |

### Passo a passo: chaves oficiais
1. Entre em <https://developer.ecoflow.com> com a sua conta e peça o acesso de desenvolvedor (a aprovação pode demorar dias). Leia o acordo: o uso previsto é **pessoal**.
2. Aprovado, abra a área de segurança (*Security*) e crie o par **AccessKey / SecretKey**.
3. No Stream Deck, ponha uma ação do plugin num botão, escolha "Chaves de desenvolvedor", cole as duas e clique em **Conectar**. O plugin testa os servidores das três regiões e guarda o que aceitar.

Erro "chaves recusadas": chave errada ou de outra região. "Aparelho não atendido": a API oficial não cobre aquele modelo.

### Passo a passo: e-mail e senha (não oficial)
1. Na tela do botão, escolha "E-mail e senha do aplicativo", preencha e marque que leu os riscos.
2. Depois de conectar, abra **Aparelhos**, digite o **número de série** (no aplicativo, nas informações do aparelho), um nome e o **modelo**.
3. Para sair, **Desconectar e apagar os dados**.

**As chaves do modo oficial** (AccessKey e SecretKey) ficam em texto puro no `config.json` (0600): quem conseguir ler os seus arquivos consegue usá-las.

**A senha** é guardada cifrada (AES-256-GCM, IV aleatório) em `config.json` (0600) e decifrada só para fazer login de novo quando o servidor recusa as credenciais (no máximo uma vez a cada 10 min). A chave aleatória fica no cofre do sistema: Chaves do macOS (`security`), Secret Service no Linux (`secret-tool`) ou DPAPI no Windows. **Sem cofre, a chave vai para `cofre.pem` (0600) na mesma pasta: proteção fraca.** Em todos os casos isso protege contra leitura casual e cópia do arquivo, **não** contra programas rodando com o seu usuário.

Use **Desconectar** antes de apagar o plugin, para a chave também sair do cofre do sistema.

## Modelos
**Testado em aparelho real (01/01/2027, macOS e MiraBox N4 Pro):** bateria, watts de saída e saída AC numa DELTA E980 (perfil DELTA 2). Os demais comandos e modelos foram testados só em simulador (servidor e broker falsos).

| Modelo | Chaves oficiais | E-mail e senha |
|---|---|---|
| DELTA 2 (e o DELTA E980, usado como Delta 2) | AC, X-Boost, USB, 12 V, limites, carga AC | idem |
| DELTA 2 Max | AC, X-Boost, USB, 12 V, limites, carga AC | AC, USB, 12 V, limites, carga AC |
| DELTA 3 1500 | só leitura | AC, X-Boost, USB, 12 V, limites, carga AC |
| River 2 / River 2 Max | só leitura | AC, X-Boost, 12 V, descarga, carga AC (2 Max: também limite de carga) |
| River 2 Pro | AC, X-Boost, 12 V, limites | idem, mais carga AC |
| DELTA Pro | AC, X-Boost, 12 V, limites, carga AC | idem |
| DELTA Max | AC, USB, 12 V, limites | AC, X-Boost, USB, 12 V, limites, carga AC |
| DELTA Mini | só leitura | AC, X-Boost, 12 V, limite de carga, carga AC |
| River Pro / River Max | só leitura | AC, X-Boost, 12 V, limite de carga |
| River Mini | só leitura | AC, X-Boost, limite de carga |
| DELTA Pro 3 | AC alta/baixa, X-Boost, 12 V, limites, carga AC | sem suporte (protocolo binário) |
| DELTA 3 Max / Max Plus | AC (e AC 2 no Plus), 12 V, X-Boost, limites | sem suporte |
| DELTA Pro Ultra | AC, X-Boost, limites, carga AC (sem a saída DC) | sem suporte |
| PowerStream | leitura e limites | sem suporte |
| Smart Plug | ligar/desligar, watts | sem suporte |
| STREAM / STREAM 5000 | saídas AC | sem suporte |
| WAVE 2 | ligar/desligar | idem |
| GLACIER | leitura e modo ECO | idem |
| Smart Home Panel 2 | bateria, limite de carga, potência de carga | sem suporte |
| Smart Home Panel, Power Kits, PowerOcean | só leitura | sem suporte |
| Outros | só leitura do que vier | só leitura do que vier |

O modelo é detectado pelo nome informado pela API ou pelo começo do número de série; se errar, escolha na tela.

### DELTA E980
Pelo que lojas publicam, o E980 é o *DELTA 2 Black*: 980 Wh LiFePO4, 500 W AC. **Não confirmado** em documento oficial: o prefixo do número de série, se a API oficial o atende, as saídas USB/12 V e a faixa de carga AC. Se não for detectado, escolha "DELTA 2 / E980". O integrador do Home Assistant reconhecer o aparelho como Delta 2 é o motivo de usar esse perfil.
