// Descoberta dos aparelhos na rede local: escuta os anúncios (UDP 6666, 6667 e 7000) e, para a 3.5, pergunta na 7000.
// Só aceita anúncio de aparelho já conhecido da conta e vindo de um endereço privado.
import dgram from 'node:dgram';
import os from 'node:os';
import { decodeDiscovery, discoveryRequest } from './local-protocol.mjs';
import { lanMode, allowedHost, isPrivateIp } from './local-device.mjs';

const ASK_EVERY_MS = 6000;

/** Endereço próprio e de broadcast de cada rede privada deste computador. */
function networks() {
  const toInt = (ip) => ip.split('.').reduce((n, x) => n * 256 + Number(x), 0) >>> 0;
  const toIp = (n) => [24, 16, 8, 0].map((s) => (n >>> s) & 255).join('.');
  return Object.values(os.networkInterfaces()).flat()
    .filter((i) => i && i.family === 'IPv4' && !i.internal && isPrivateIp(i.address))
    .map((i) => ({ ip: i.address, broadcast: toIp((toInt(i.address) | ~toInt(i.netmask)) >>> 0) }));
}

export class Discovery {
  /** `onFound({ id, ip, version })`; `known(id)` filtra; `missing()` diz se ainda há aparelho a achar; `onBusy(porta)`. */
  constructor({ onFound, known, missing = () => true, onBusy = () => {} }) {
    Object.assign(this, { onFound, known, missing, onBusy });
    this.sockets = [];
    this.timer = null;
  }

  get running() { return this.timer !== null; }

  start() {
    const mode = lanMode();
    if (this.running || mode.disabled) return;
    if (mode.test) { this.asker = this.listen(mode.udp, '127.0.0.1'); }
    else {
      this.listen(6666); this.listen(6667);
      this.asker = this.listen(7000);   // no macOS o AirPlay pode ocupar a 7000: segue sem ela
    }
    this.timer = setInterval(() => this.ask(), ASK_EVERY_MS);
  }

  listen(port, address) {
    const s = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    s.on('error', () => {
      this.sockets = this.sockets.filter((x) => x !== s);
      try { s.close(); } catch { /* já fechado */ }
      this.onBusy(port);
    });
    s.on('message', (datagram, from) => {
      const d = decodeDiscovery(datagram);
      // vale o endereço de quem enviou, não o que o texto diz
      if (d && allowedHost(from.address) && this.known(d.id)) this.onFound({ id: d.id, ip: from.address, version: d.version });
    });
    s.bind(port, address, () => { if (s === this.asker) this.ask(); });
    this.sockets.push(s);
    return s;
  }

  ask() {
    const mode = lanMode(), s = this.asker;
    if (mode.disabled || !this.sockets.includes(s) || !this.missing()) return;
    const send = (ip, to, port) => s.send(discoveryRequest(ip), port, to, () => {});
    try {
      if (mode.test) { if (mode.request) send('127.0.0.1', '127.0.0.1', mode.request); return; }
      s.setBroadcast(true);
      for (const n of networks()) send(n.ip, n.broadcast, 7000);
    } catch { /* rede fora do ar: tenta de novo na próxima */ }
  }

  stop() {
    clearInterval(this.timer);
    this.timer = null;
    for (const s of this.sockets.splice(0)) { try { s.close(); } catch { /* já fechado */ } }
  }
}
