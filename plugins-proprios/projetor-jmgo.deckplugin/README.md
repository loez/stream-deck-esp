# Projetor JMGO (Android TV)

[English](README.en.md)

Plugin para o Stream Deck ESP: liga/desliga, volume e mudo de projetor JMGO com Android TV pela rede local. **Não oficial**: sem relação com a JMGO ou o Google.

- **Instalar:** no app, Configurações > Plugins de Terceiros > Instalar do GitHub, com o endereço desta pasta.
- **Pareamento, Wake-on-LAN, termos e problemas:** [tutorial](../../docs/PLUGIN-PROJETOR-JMGO.md).
- **Testado:** só testes automáticos com aparelho falso (`cd node && npm run test:plugin-jmgo`). Esta versão ainda não foi pareada com um projetor real.
- Sem dependências. Licença [MIT](LICENSE). Os números de campo do protocolo seguem o projeto [androidtv-remote](https://github.com/louis49/androidtv-remote) (implementação própria, sem código copiado).
