// Cliente MQTT 3.1.1 mínimo, sem dependências: CONNECT, SUBSCRIBE, PUBLISH, PUBACK, PING. Sem fila e sem retransmissão.
import net from 'node:net';
import tls from 'node:tls';

const MAX = 1 << 20;   // pacote maior que 1 MB: derruba a conexão
const str = (s) => { const b = Buffer.from(s, 'utf8'); return Buffer.concat([Buffer.from([b.length >> 8, b.length & 255]), b]); };
export function packet(type, body) {
  let n = body.length; const len = [];
  do { const d = n % 128; n = Math.floor(n / 128); len.push(n ? d | 128 : d); } while (n);
  return Buffer.concat([Buffer.from([type, ...len]), body]);
}
/** Separa os pacotes completos do início do buffer: [[primeiroByte, corpo], ...] e o que sobrou. */
export function parse(buf) {
  const out = [];
  for (;;) {
    let n = 0, mult = 1, i = 1;
    for (;;) {
      if (i >= buf.length) return [out, buf];
      const d = buf[i++]; n += (d & 127) * mult; mult *= 128;
      if (!(d & 128)) break;
      if (i > 4) throw new Error('mqtt: tamanho inválido');
    }
    if (n > MAX) throw new Error('mqtt: pacote grande demais');
    if (buf.length < i + n) return [out, buf];
    out.push([buf[0], buf.subarray(i, i + n)]); buf = buf.subarray(i + n);
  }
}

export class MqttClient {
  constructor({ host, port, tls: secure = true, clientId, username, password, keepalive = 30, timeout = 8000 }) {
    this.o = { host, port, secure, clientId, username, password, keepalive, timeout };
    this.connected = false; this.onMessage = () => {}; this.seq = 0; this.subacks = new Map();
  }
  connect() {
    const { host, port, secure, clientId, username, password, keepalive, timeout } = this.o;
    return new Promise((resolve, reject) => {
      let buf = Buffer.alloc(0), settled = false, got = Date.now();
      const done = (err) => { if (settled) return; settled = true; clearTimeout(timer); if (err) { this.close(); reject(err); } else resolve(); };
      const hello = () => this.socket.write(packet(0x10, Buffer.concat([str('MQTT'), Buffer.from([4, 0xc2, keepalive >> 8, keepalive & 255]), str(clientId), str(username), str(password)])));
      // TLS sempre verifica o certificado e o nome do servidor
      this.socket = secure ? tls.connect({ host, port, servername: host, rejectUnauthorized: true }, hello) : net.connect({ host, port }, hello);
      const timer = setTimeout(() => done(new Error('mqtt: tempo esgotado')), timeout);
      this.socket.on('error', () => done(new Error('mqtt: falha de conexão')));
      this.socket.on('close', () => { this.connected = false; clearInterval(this.ping); this.subacks.forEach((s) => s.reject(new Error('mqtt: conexão fechada'))); this.subacks.clear(); done(new Error('mqtt: conexão fechada')); });
      this.socket.on('data', (chunk) => {
        got = Date.now();
        let packets;
        try { [packets, buf] = parse(Buffer.concat([buf, chunk])); } catch (e) { this.close(); return done(e); }
        for (const [head, body] of packets) {
          const type = head >> 4;
          if (type === 2) {   // CONNACK
            if (body[1] !== 0) return done(Object.assign(new Error('mqtt: recusado'), { auth: body[1] === 4 || body[1] === 5 }));
            this.connected = true;
            this.ping = setInterval(() => { if (Date.now() - got > keepalive * 2000) return this.close(); this.socket.write(Buffer.from([0xc0, 0])); }, keepalive * 500);
            done();
          } else if (type === 3) {   // PUBLISH
            const tlen = body.readUInt16BE(0), topic = body.toString('utf8', 2, 2 + tlen), qos = (head >> 1) & 3;
            let at = 2 + tlen;
            if (qos) { this.socket.write(packet(0x40, body.subarray(at, at + 2))); at += 2; }
            this.onMessage(topic, body.subarray(at));
          } else if (type === 9) {   // SUBACK
            const id = body.readUInt16BE(0), s = this.subacks.get(id); this.subacks.delete(id);
            if (s) [...body.subarray(2)].includes(0x80) ? s.reject(new Error('mqtt: assinatura recusada')) : s.resolve();
          }
        }
      });
    });
  }
  nextId() { this.seq = (this.seq % 65535) + 1; return Buffer.from([this.seq >> 8, this.seq & 255]); }
  subscribe(topics) {
    if (!this.connected) return Promise.reject(new Error('mqtt: desconectado'));
    const id = this.nextId(), n = id.readUInt16BE(0);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.subacks.delete(n); reject(new Error('mqtt: sem resposta à assinatura')); }, this.o.timeout);
      this.subacks.set(n, { resolve: () => { clearTimeout(timer); resolve(); }, reject: (e) => { clearTimeout(timer); reject(e); } });
      this.socket.write(packet(0x82, Buffer.concat([id, ...topics.flatMap((t) => [str(t), Buffer.from([1])])])));
    });
  }
  /** QoS 1, uma vez só. */
  publish(topic, payload) {
    if (!this.connected) throw new Error('mqtt: desconectado');
    this.socket.write(packet(0x32, Buffer.concat([str(topic), this.nextId(), Buffer.from(payload)])));
  }
  close() { this.connected = false; clearInterval(this.ping); if (this.socket && !this.socket.destroyed) { this.socket.end(Buffer.from([0xe0, 0])); this.socket.destroySoon?.(); } }
}
