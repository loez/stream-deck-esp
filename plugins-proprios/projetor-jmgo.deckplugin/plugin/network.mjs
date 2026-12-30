// Rede local: procurar aparelhos (mDNS e, a pedido, varredura da porta de controle), ler o MAC na tabela ARP e Wake-on-LAN.
import dgram from 'node:dgram';
import net from 'node:net';
import os from 'node:os';
import fs from 'node:fs';
import { execFile } from 'node:child_process';

export const SERVICE = '_androidtvremote2._tcp.local';

// ---------- mDNS (consulta de um tiro; a resposta volta direto para a nossa porta, sem disputar a 5353) ----------
export function dnsQuery(name, type) {
  const labels = name.split('.').map((l) => Buffer.concat([Buffer.from([Buffer.byteLength(l)]), Buffer.from(l)]));
  const head = Buffer.alloc(12); head.writeUInt16BE(1, 4);
  const tail = Buffer.alloc(5); tail.writeUInt16BE(type, 1); tail.writeUInt16BE(0x8001, 3);   // classe IN, pedindo resposta unicast
  return Buffer.concat([head, ...labels, tail]);
}

function readName(buf, at) {
  const parts = [];
  let end = 0;
  for (let hops = 0; hops < 64; hops++) {
    const n = buf[at];
    if (n === undefined) throw new Error('nome truncado');
    if (n === 0) return [parts.join('.'), end || at + 1];
    if ((n & 0xc0) === 0xc0) { end ||= at + 2; at = buf.readUInt16BE(at) & 0x3fff; continue; }
    parts.push(buf.toString('utf8', at + 1, at + 1 + n));
    at += 1 + n;
  }
  throw new Error('nome em laço');
}

/** Registros PTR (12), SRV (33) e A (1) de uma resposta DNS; [] se malformada. */
export function dnsRecords(buf) {
  try {
    const counts = [4, 6, 8, 10].map((i) => buf.readUInt16BE(i));
    let at = 12;
    for (let i = 0; i < counts[0]; i++) at = readName(buf, at)[1] + 4;
    const out = [];
    for (let i = 0; i < counts[1] + counts[2] + counts[3]; i++) {
      const [name, p] = readName(buf, at);
      const type = buf.readUInt16BE(p), size = buf.readUInt16BE(p + 8), data = p + 10;
      if (type === 12) out.push({ type, name, target: readName(buf, data)[0] });
      else if (type === 33) out.push({ type, name, port: buf.readUInt16BE(data + 4), target: readName(buf, data + 6)[0] });
      else if (type === 1 && size === 4) out.push({ type, name, address: [...buf.subarray(data, data + 4)].join('.') });
      at = data + size;
    }
    return out;
  } catch { return []; }
}

const interfaces = () => Object.values(os.networkInterfaces()).flatMap((l) => l || []).filter((i) => i.family === 'IPv4' && !i.internal);

/** [{ name, hostname, host }] anunciados na rede. `target` só muda nos testes. */
export function mdnsSearch({ timeoutMs = 3000, target = { address: '224.0.0.251', port: 5353 } } = {}) {
  return new Promise((resolve) => {
    const services = new Map(), hosts = new Map();
    const multicast = target.address.startsWith('224.');
    const sockets = (multicast ? interfaces().map((i) => i.address) : [undefined]).map((local) => {
      const socket = dgram.createSocket('udp4');
      const ask = (name, type) => socket.send(dnsQuery(name, type), target.port, target.address, () => {});
      socket.on('error', () => {});
      socket.on('message', (msg) => {
        for (const r of dnsRecords(msg)) {
          if (r.type === 12 && r.name === SERVICE && !services.has(r.target)) { services.set(r.target, {}); ask(r.target, 33); }
          else if (r.type === 33 && r.name.endsWith(SERVICE)) { services.set(r.name, { hostname: r.target }); if (!hosts.has(r.target)) ask(r.target, 1); }
          else if (r.type === 1) hosts.set(r.name, r.address);
        }
      });
      socket.bind(0, local, () => { if (local) { try { socket.setMulticastInterface(local); } catch { /* interface sem multicast */ } } ask(SERVICE, 12); });
      return { socket, ask };
    });
    const retry = setInterval(() => sockets.forEach((s) => s.ask(SERVICE, 12)), 900);   // multicast se perde com frequência no Wi-Fi
    setTimeout(() => {
      clearInterval(retry);
      sockets.forEach((s) => { try { s.socket.close(); } catch { /* já fechado */ } });
      resolve([...services].map(([instance, s]) => ({ name: instance.replace(`.${SERVICE}`, ''), hostname: s.hostname || '', host: hosts.get(s.hostname) })).filter((d) => d.host));
    }, timeoutMs);
  });
}

/** Varredura da porta de controle nas redes /24 locais. Só quando o usuário pede "Procurar" e o mDNS não achou nada. */
export async function scanPort({ port = 6466, timeoutMs = 900, addresses } = {}) {
  const list = addresses ?? interfaces().flatMap((i) => Array.from({ length: 254 }, (_, n) => `${i.address.split('.').slice(0, 3).join('.')}.${n + 1}`));
  const found = [];
  let next = 0;
  const probe = (host) => new Promise((resolve) => {
    const s = net.connect({ host, port });
    const end = (ok) => { s.destroy(); resolve(ok); };
    s.setTimeout(timeoutMs, () => end(false));
    s.once('connect', () => end(true)).once('error', () => end(false));
  });
  await Promise.all(Array.from({ length: 48 }, async () => { while (next < list.length) { const host = list[next++]; if (await probe(host)) found.push({ name: 'Android TV', hostname: '', host }); } }));
  return found;
}

// ---------- MAC e Wake-on-LAN ----------
export function normalizeMac(mac) {
  const m = String(mac || '').match(/^\s*((?:[0-9a-f]{1,2}[:-]){5}[0-9a-f]{1,2})\s*$/i);
  if (!m) return '';
  const out = m[1].split(/[:-]/).map((p) => p.padStart(2, '0').toLowerCase()).join(':');
  return out === '00:00:00:00:00:00' || out === 'ff:ff:ff:ff:ff:ff' ? '' : out;
}
const IPV4 = /^(\d{1,3}\.){3}\d{1,3}$/;
/** O MAC do IP na saída de `arp`/`ip neigh`/`/proc/net/arp` (formatos do macOS, Windows e Linux). */
export function macFromTable(text, host) {
  for (const line of String(text).split('\n')) {
    const words = line.trim().split(/[\s()]+/);
    if (!words.includes(host)) continue;
    for (const w of words) { const mac = normalizeMac(w); if (mac) return mac; }
  }
  return '';
}
const run = (cmd, args) => new Promise((resolve) => execFile(cmd, args, { timeout: 3000, windowsHide: true }, (err, out) => resolve(err ? '' : String(out))));
export async function lookupMac(host, { platform = process.platform, exec = run, read = (f) => fs.readFileSync(f, 'utf8') } = {}) {
  if (!IPV4.test(host)) return '';   // um nome não aparece na tabela ARP (e nada estranho vai para o comando)
  if (platform === 'linux') {
    try { const mac = macFromTable(read('/proc/net/arp'), host); if (mac) return mac; } catch { /* sem /proc */ }
    return macFromTable(await exec('ip', ['neigh', 'show', host]), host);
  }
  if (platform === 'win32') return macFromTable(await exec('arp', ['-a', host]), host);
  return macFromTable(await exec('/usr/sbin/arp', ['-n', host]), host);   // caminho completo: o app do macOS tem PATH curto
}

export function broadcastAddresses() {
  const out = new Set(['255.255.255.255']);
  for (const i of interfaces()) {
    const ip = i.address.split('.').map(Number), mask = i.netmask.split('.').map(Number);
    out.add(ip.map((o, n) => o | (~mask[n] & 255)).join('.'));
  }
  return [...out];
}
export function magicPacket(mac) {
  const bytes = Buffer.from(normalizeMac(mac).split(':').map((h) => parseInt(h, 16)));
  if (bytes.length !== 6) throw new Error('MAC inválido');
  return Buffer.concat([Buffer.alloc(6, 0xff), ...Array.from({ length: 16 }, () => bytes)]);
}
export async function wakeOnLan(mac, { addresses = broadcastAddresses(), ports = [9, 7], rounds = 3 } = {}) {
  const packet = magicPacket(mac);
  const socket = dgram.createSocket('udp4');
  socket.on('error', () => {});
  await new Promise((r) => socket.bind(0, r));
  socket.setBroadcast(true);
  for (let i = 0; i < rounds; i++) {
    for (const a of addresses) for (const p of ports) socket.send(packet, p, a, () => {});
    await new Promise((r) => setTimeout(r, 300));
  }
  socket.close();
}
