// A janela do app manda a chave do dono (DATA/owner-key) nos pedidos ao nosso servidor: assim ela abre mesmo que o sistema
// não consiga dizer de qual conta é a conexão. Só para o nosso endereço e as nossas portas; nada vai para outros sites.
const fs = require('node:fs');

function addOwnerHeader(session, { keyFile, ports, enabled = () => true }) {
  session.webRequest.onBeforeSendHeaders({ urls: ['http://localhost/*', 'http://127.0.0.1/*', 'ws://127.0.0.1/*'] }, (details, done) => {
    const headers = details.requestHeaders;
    try {
      if (enabled() && ports.includes(Number(new URL(details.url).port))) headers['X-Deck-Owner'] = fs.readFileSync(keyFile, 'utf8').trim();
    } catch { /* sem chave ainda: vale a identificação pelo sistema */ }
    done({ requestHeaders: headers });
  });
}

module.exports = { addOwnerHeader };
