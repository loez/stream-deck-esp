// Aparelho Tuya FALSO na rede local, só em 127.0.0.1 (3.3, 3.4 e 3.5). Lado do aparelho escrito à parte do plugin,
// para um erro não passar despercebido por estar nos dois; os vetores fixos (tuya-local-vectors.ts) conferem o cliente.
import net from 'node:net';
import dgram from 'node:dgram';
import crypto from 'node:crypto';
import zlib from 'node:zlib';

const u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32BE(n >>> 0); return b; };
const hmac = (k: Buffer, d: Buffer) => crypto.createHmac('sha256', k).update(d).digest();
const ecb = (k: Buffer, d: Buffer, pad = true) => { const c = crypto.createCipheriv('aes-128-ecb', k, null); c.setAutoPadding(pad); return Buffer.concat([c.update(d), c.final()]); };
const unecb = (k: Buffer, d: Buffer) => { const c = crypto.createDecipheriv('aes-128-ecb', k, null); return Buffer.concat([c.update(d), c.final()]); };
const UDP_KEY = crypto.createHash('md5').update('yGAdlopoPVldABfn').digest();

function frame55(seq: number, cmd: number, payload: Buffer, key?: Buffer, retcode: number | null = 0): Buffer {
  const body = retcode === null ? payload : Buffer.concat([u32(retcode), payload]);
  const data = Buffer.concat([u32(0x55aa), u32(seq), u32(cmd), u32(body.length + (key ? 36 : 8)), body]);
  return Buffer.concat([data, key ? hmac(key, data) : u32(zlib.crc32(data)), u32(0xaa55)]);
}
function frame66(seq: number, cmd: number, payload: Buffer, key: Buffer, retcode: number | null = 0): Buffer {
  const body = retcode === null ? payload : Buffer.concat([u32(retcode), payload]);
  const head = Buffer.concat([u32(0x6699), Buffer.alloc(2), u32(seq), u32(cmd), u32(body.length + 28)]);
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-128-gcm', key, iv);
  c.setAAD(head.subarray(4));
  const enc = Buffer.concat([c.update(body), c.final()]);
  return Buffer.concat([head, iv, enc, c.getAuthTag(), u32(0x9966)]);
}

/** Anúncio que o aparelho manda por UDP (porta escolhida pelo teste, nunca 6666/6667/7000). */
export function broadcast(version: string, info: Record<string, unknown>): Buffer {
  const json = Buffer.from(JSON.stringify({ ...info, version }));
  return version === '3.5' ? frame66(0, 19, json, UDP_KEY) : frame55(0, version === '3.4' ? 35 : 19, ecb(UDP_KEY, json));
}
export const sendUdp = (datagram: Buffer, port: number) => new Promise<void>((r) => { const s = dgram.createSocket('udp4'); s.send(datagram, port, '127.0.0.1', () => { s.close(); r(); }); });
export const freeUdpPort = () => new Promise<number>((r) => { const s = dgram.createSocket('udp4'); s.bind(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)); }); });
export const freeTcpPort = () => new Promise<number>((r) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address() as net.AddressInfo; s.close(() => r(port)); }); });

/** Responde ao pedido de descoberta da 3.5. `asked` guarda o que o app mandou. */
export async function discoveryResponder(answer: () => Buffer) {
  const s = dgram.createSocket('udp4'), asked: any[] = [];
  s.on('message', (m, from) => {
    const d = crypto.createDecipheriv('aes-128-gcm', UDP_KEY, m.subarray(18, 30));
    d.setAAD(m.subarray(4, 18)); d.setAuthTag(m.subarray(m.length - 20, m.length - 4));
    asked.push({ cmd: m.readUInt32BE(10), ...JSON.parse(Buffer.concat([d.update(m.subarray(30, m.length - 20)), d.final()]).toString()) });
    s.send(answer(), from.port, from.address);
  });
  await new Promise<void>((r) => s.bind(0, '127.0.0.1', r));
  return { port: s.address().port, asked, close: () => s.close() };
}

export interface SimOptions { version: '3.3' | '3.4' | '3.5'; key: string; dps: Record<string, unknown>; port?: number; device22?: boolean }

export async function startSim(o: SimOptions) {
  const key = Buffer.from(o.key), sockets = new Set<net.Socket>();
  const sim = {
    dps: { ...o.dps }, port: 0, connections: 0, maxOpen: 0, heartbeats: 0, key: o.key,
    sets: [] as Record<string, unknown>[], queries: [] as number[], refreshes: [] as number[][],
    split: false,          // manda a resposta em pedacinhos
    mute: false,           // não responde aos pedidos
    dropNext: false,       // derruba a conexão no próximo pedido
    refuse: false,         // responde com código de erro
    silentAck: false,      // confirma com corpo vazio e não manda o STATUS
    ignore: false,         // confirma, mas não muda nada
    /** Atualização espontânea (cmd 8), como quando alguém usa o controle remoto. */
    push(dps: Record<string, unknown>) { Object.assign(sim.dps, dps); for (const s of sockets) (s as any).status(dps); },
    open: () => sockets.size,
    drop() { for (const s of sockets) s.destroy(); },
    close: () => new Promise<void>((r) => { sim.drop(); server.close(() => r()); }),
  };
  const server = net.createServer((sock) => {
    sim.connections++; sockets.add(sock); sim.maxOpen = Math.max(sim.maxOpen, sockets.size);
    sock.on('close', () => sockets.delete(sock)); sock.on('error', () => {});
    const k = Buffer.from(sim.key);
    let buf: Buffer = Buffer.alloc(0), session: Buffer | null = null, mine: Buffer = Buffer.alloc(0), theirs: Buffer = Buffer.alloc(0), seq = 100;
    const use = () => session ?? k;
    // um quadro por vez: o aparelho de verdade não mistura os pedaços de duas respostas (no Windows a pausa de 1 ms dura ~15 ms e o heartbeat caía no meio)
    let sending: Promise<void> = Promise.resolve();
    const write = (data: Buffer) => (sending = sending.then(async () => {
      if (!sim.split) return void sock.write(data);
      for (let i = 0; i < data.length; i += 7) { if (sock.destroyed) return; sock.write(data.subarray(i, i + 7)); await new Promise((r) => setTimeout(r, 1)); }
    }));
    const frame = (cmd: number, body: Buffer, retcode = 0) => (o.version === '3.5' ? frame66(seq++, cmd, body, use(), retcode) : frame55(seq++, cmd, body, o.version === '3.4' ? use() : undefined, retcode));
    /** Conteúdo como o aparelho monta: na 3.x com cabeçalho "3.x" nos STATUS; na 3.4 tudo cifrado. */
    const content = (object: object | null, header: boolean) => {
      if (object === null) return o.version === '3.4' ? ecb(use(), Buffer.alloc(0)) : Buffer.alloc(0);
      const json = Buffer.from(JSON.stringify(object)), h = header ? Buffer.concat([Buffer.from(o.version), Buffer.alloc(12)]) : Buffer.alloc(0);
      if (o.version === '3.5') return Buffer.concat([h, json]);
      if (o.version === '3.4') return ecb(use(), Buffer.concat([h, json]));
      return Buffer.concat([h, ecb(k, json)]);
    };
    const statusFrame = (dps: object) => frame(8, content(o.version === '3.3' ? { dps, t: 1700000000 } : { protocol: 4, t: 1700000000, data: { dps } }, true));
    (sock as any).status = (dps: object) => write(statusFrame(dps));
    const refusal = () => (o.version === '3.3' ? ecb(k, Buffer.from('json obj data unvalid')) : content(null, false));

    const handle = (cmd: number, payload: Buffer) => {
      if (cmd === 9) { sim.heartbeats++; return write(frame(9, content(null, false))); }
      if (o.version !== '3.3' && cmd === 3) {
        theirs = o.version === '3.4' ? unecb(k, payload) : payload;
        mine = crypto.randomBytes(16);
        const reply = Buffer.concat([mine, hmac(k, theirs)]);
        return write(frame(4, o.version === '3.4' ? ecb(k, reply) : reply));
      }
      if (o.version !== '3.3' && cmd === 5) {
        const got = o.version === '3.4' ? unecb(k, payload) : payload;
        if (!got.equals(hmac(k, mine))) return void sock.destroy();
        const x = Buffer.from(theirs.map((b, i) => b ^ mine[i]!));
        if (o.version === '3.4') session = ecb(k, x, false);
        else { const c = crypto.createCipheriv('aes-128-gcm', k, theirs.subarray(0, 12)); session = Buffer.concat([c.update(x), c.final()]); }
        return;
      }
      if (o.version !== '3.3' && !session) return void sock.destroy();
      // tira o cabeçalho "3.x" (fora da cifra na 3.3, dentro na 3.4)
      let body = payload;
      if (o.version === '3.3') { if (body.subarray(0, 3).toString() === '3.3') body = body.subarray(15); body = unecb(k, body); }
      else { if (o.version === '3.4') body = unecb(use(), body); if (body.subarray(0, 3).toString() === o.version) body = body.subarray(15); }
      const json = JSON.parse(body.toString()), dps = json.dps ?? json.data?.dps;
      if (sim.dropNext) { sim.dropNext = false; return void sock.destroy(); }
      if (sim.mute) return;
      if (cmd === 18) { sim.refreshes.push(json.dpId); return write(statusFrame(Object.fromEntries(json.dpId.filter((i: number) => sim.dps[i] !== undefined).map((i: number) => [i, sim.dps[i]])))); }
      if (cmd === 10 || cmd === 16) {
        sim.queries.push(cmd);
        if (o.device22) return write(frame(cmd, refusal(), 1));
        return write(frame(cmd, content(o.version === '3.3' ? { devId: 'x', dps: sim.dps } : { dps: sim.dps }, false)));
      }
      if (cmd === 7 || cmd === 13) {
        if (sim.refuse) return write(frame(cmd, content(null, false), 1));
        if (Object.values(dps).every((v) => v === null)) {   // consulta "device22"
          sim.queries.push(cmd);
          return write(Buffer.concat([frame(cmd, content(null, false)), statusFrame(Object.fromEntries(Object.keys(dps).filter((i) => sim.dps[i] !== undefined).map((i) => [i, sim.dps[i]])))]));
        }
        if (sim.ignore) return write(frame(cmd, content(null, false)));
        sim.sets.push(dps); Object.assign(sim.dps, dps);
        if (sim.silentAck) return write(frame(cmd, content(null, false)));
        return write(Buffer.concat([frame(cmd, content(null, false)), statusFrame(dps)]));   // confirmação e STATUS colados
      }
    };
    sock.on('data', (chunk: Buffer) => {
      buf = Buffer.concat([buf, chunk]);
      try {
        for (;;) {
          const head = o.version === '3.5' ? 18 : 16;
          if (buf.length < head) return;
          if (buf.readUInt32BE(0) !== (o.version === '3.5' ? 0x6699 : 0x55aa)) return void sock.destroy();   // versão errada: desliga
          const total = head + buf.readUInt32BE(head - 4) + (o.version === '3.5' ? 4 : 0);
          if (buf.length < total) return;
          const f = buf.subarray(0, total); buf = buf.subarray(total);
          if (o.version === '3.5') {
            const d = crypto.createDecipheriv('aes-128-gcm', use(), f.subarray(18, 30));
            d.setAAD(f.subarray(4, 18)); d.setAuthTag(f.subarray(total - 20, total - 4));
            handle(f.readUInt32BE(10), Buffer.concat([d.update(f.subarray(30, total - 20)), d.final()]));
          } else {
            const n = o.version === '3.4' ? 32 : 4, data = f.subarray(0, total - 4 - n), sum = f.subarray(total - 4 - n, total - 4);
            if (!sum.equals(o.version === '3.4' ? hmac(use(), data) : u32(zlib.crc32(data)))) return void sock.destroy();
            handle(f.readUInt32BE(8), data.subarray(16));
          }
        }
      } catch { sock.destroy(); }   // chave errada: o aparelho de verdade também só desliga
    });
  });
  await new Promise<void>((r) => server.listen(o.port ?? 0, '127.0.0.1', r));
  sim.port = (server.address() as net.AddressInfo).port;
  return sim;
}
