// Outro programa na nossa porta: o servidor escuta só em IPv4; quem responder em ::1 é outro programa, e o navegador (que tenta ::1 primeiro
// em "localhost") cai nele em vez do app. Caso real: o servidor WebSocket do OBS configurado na mesma porta.
const net = require('node:net');

/** Alguém aceita conexão neste endereço e porta? */
function answers(host, port, ms = 800) {
  return new Promise((resolve) => {
    const s = net.connect({ host, port });
    const done = (v) => { clearTimeout(t); s.destroy(); resolve(v); };
    const t = setTimeout(() => done(false), ms);
    s.once('connect', () => done(true));
    s.once('error', () => done(false));
  });
}
const foreignOnPort = (port) => answers('::1', port);

module.exports = { answers, foreignOnPort };
