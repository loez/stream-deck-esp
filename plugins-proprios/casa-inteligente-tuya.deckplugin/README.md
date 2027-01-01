# Casa Inteligente (Tuya / Smart Life)

[English](README.en.md)

Plugin para o Stream Deck ESP: ar-condicionado, tomadas e TV por infravermelho do seu app Smart Life / Tuya Smart, pela Tuya Cloud do **seu** projeto e, se você ligar, pela **rede local** (ar Wi-Fi e tomadas). **Compatível, não oficial**: não é feito nem endossado pela Tuya.

- **Instalar:** no app, Configurações > Plugins de Terceiros > Instalar do GitHub, com o endereço desta pasta.
- **Como obter as chaves, passo a passo, termos, cotas e erros:** [tutorial completo](../../docs/PLUGIN-CASA-INTELIGENTE.md).
- **Controle local (opcional, desligado por padrão):** na tela do botão, "Controle local (rede)". Se a rede local não der, o comando vai pela nuvem. Infravermelho é sempre pela nuvem. **Nunca testado em aparelho real.**
- **Testado:** **não testado com conta nem aparelhos reais**; só testes automáticos com nuvem e aparelho falsos (`cd node && npm run test:plugin-tuya`). Esta versão ainda não foi usada com conta ou aparelhos reais.
- **Dados:** chaves só no seu computador, sem criptografia, legíveis pelo seu usuário, fora do backup.
- Sem dependências. Licença [MIT](LICENSE).
