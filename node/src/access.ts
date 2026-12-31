// Quem está do outro lado de uma conexão vinda deste computador. O endereço de loopback vale para qualquer conta da máquina, então o servidor
// pergunta ao sistema de quem é o socket: a mesma conta usa tudo como antes; as outras precisam da chave de DATA/owner-key (arquivo 0600).
//   Linux: /proc/net/tcp e tcp6 (dono do socket). macOS: lsof (sem root ele só lista os processos da própria conta). Windows: assets/peer.ps1.
// Três respostas: 'same', 'other' (identificado: não é a mesma conta) e 'unknown'. Com a identificação funcionando, 'unknown' é recusado.
// Se ela não funciona neste computador (a prova com um processo filho falha), o acesso local fica como era antes, com aviso no log:
// trancar o dono fora da própria página seria pior. Não há variável de ambiente nem arquivo que troque a identificação (só parâmetro, nos testes).
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import type http from 'node:http';
import { ASSETS, DATA, PORT } from './env.ts';

/** Os dois lados da conexão como o SERVIDOR os vê: address/port são do cliente. */
export type Peer = { address: string; port: number; localAddress: string; localPort: number };
export type Verdict = 'same' | 'other' | 'unknown';
export type Lookup = (peers: Peer[]) => Promise<Verdict[]>;

export const KEY_FILE = path.join(DATA, 'owner-key');
export const KEY_HEADER = 'x-deck-owner';
const COOKIE = `deck_owner_${PORT}`;   // o cookie de "localhost" não é separado por porta: o nome é

export const plainIp = (a: string): string => a.toLowerCase().replace(/^::ffff:/, '');
const bare = (a: string): string => plainIp(a).replace(/%.*$/, '');   // sem a zona do IPv6 link-local

/** A conexão saiu deste computador? Vale toda a faixa de loopback e qualquer endereço de qualquer interface (virtual e link-local também):
 *  um processo local pode sair por qualquer um deles. Uma placa na rede tem endereço próprio e não entra aqui. */
export function isThisMachine(address: string, interfaces: ReturnType<typeof os.networkInterfaces> = os.networkInterfaces()): boolean {
  const a = bare(address);
  return /^127\.\d+\.\d+\.\d+$/.test(a) || a === '::1' || Object.values(interfaces).some((list) => (list ?? []).some((i) => bare(i.address) === a));
}

// ---------- Linux ----------
/** Endereço de /proc/net/tcp(6): palavras de 32 bits na ordem de bytes da máquina. */
function procAddress(hex: string): string {
  const b = Buffer.from(hex, 'hex');
  if (os.endianness() === 'LE') b.swap32();
  if (b.length === 4) return b.join('.');
  const g: string[] = []; for (let i = 0; i < 16; i += 2) g.push(b.readUInt16BE(i).toString(16));
  if (g.slice(0, 5).every((x) => x === '0') && g[5] === 'ffff') return b.subarray(12).join('.');
  return g.every((x, i) => x === (i === 7 ? '1' : '0')) ? '::1' : g.join(':');
}
/** Linhas ESTABELECIDAS de /proc/net/tcp e tcp6 (concatenados). Sockets sem inode (já fechados) não têm dono confiável. */
export function parseProcNet(text: string): { local: string; remote: string; uid: number }[] {
  const out: { local: string; remote: string; uid: number }[] = [];
  const end = (s: string): string => { const [a, p] = s.split(':') as [string, string]; return `${procAddress(a)}|${parseInt(p, 16)}`; };
  for (const line of text.split('\n')) {
    const f = line.trim().split(/\s+/);
    if (f.length < 10 || f[3] !== '01' || f[9] === '0' || !/^[0-9A-Fa-f]+:[0-9A-Fa-f]{4}$/.test(f[1]!)) continue;
    out.push({ local: end(f[1]!), remote: end(f[2]!), uid: Number(f[7]) });
  }
  return out;
}
const side = (a: string, p: number): string => `${plainIp(a)}|${p}`;
export function linuxVerdicts(text: string, peers: Peer[], owners: Set<number>): Verdict[] {
  const rows = parseProcNet(text);
  return peers.map((p) => {
    const hit = rows.find((r) => r.local === side(p.address, p.port) && r.remote === side(p.localAddress, p.localPort));
    return !hit ? 'unknown' : owners.has(hit.uid) ? 'same' : 'other';
  });
}

// ---------- macOS ----------
/** Saída de `lsof -FpuPn`: o nome de cada conexão ("cliente->servidor") e o dono do processo. */
export function lsofVerdicts(text: string, peers: Peer[], owners: Set<number>): Verdict[] {
  const sockets = new Map<string, number>(); let uid = -1;
  const end = (s: string): string => { const m = /^\[?(.*?)\]?:(\d+)$/.exec(s); return m ? side(m[1]!, Number(m[2])) : s; };
  for (const line of text.split('\n')) {
    if (line[0] === 'p') uid = -1;
    else if (line[0] === 'u') uid = Number(line.slice(1));
    else if (line[0] === 'n') { const [a, b] = line.slice(1).split('->'); if (b) sockets.set(`${end(a!)}>${end(b)}`, uid); }
  }
  return peers.map((p) => {
    const client = side(p.address, p.port), server = side(p.localAddress, p.localPort), u = sockets.get(`${client}>${server}`);
    if (u !== undefined) return owners.has(u) ? 'same' : 'other';
    // o nosso lado aparece (o lsof funciona) e o do cliente não: é de um processo que esta conta não enxerga
    return sockets.has(`${server}>${client}`) ? 'other' : 'unknown';
  });
}

// ---------- contas que valem como "o dono" (Linux e macOS) ----------
/** Servidor como root: o dono é quem chamou o sudo. Root sem sudo (serviço do sistema) não diz quem é o dono: sem identificação. */
export function ownerUids(uid = process.getuid?.(), env: NodeJS.ProcessEnv = process.env): Set<number> | null {
  if (uid === undefined) return null;
  if (uid !== 0) return new Set([uid]);
  const sudo = Number(env.SUDO_UID);
  return Number.isInteger(sudo) && sudo > 0 ? new Set([0, sudo]) : null;
}

// ---------- Windows: um PowerShell que fica aberto e responde uma linha por conexão ----------
let helper: ChildProcess | null = null, ready = false, seq = 0;
const waiting = new Map<number, (v: Verdict) => void>();
const holdLoop = (on: boolean): void => {   // o processo auxiliar não segura o servidor aberto quando não há pergunta pendente
  const h = helper; if (!h) return;
  for (const x of [h, h.stdin, h.stdout] as any[]) x?.[on ? 'ref' : 'unref']?.();
};
function startHelper(): ChildProcess {
  const h = spawn('powershell', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(ASSETS, 'peer.ps1')], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
  let buf = '';
  const gone = () => { if (helper !== h) return; helper = null; ready = false; for (const f of [...waiting.values()]) f('unknown'); };
  h.on('error', gone); h.on('exit', gone); h.stdin!.on('error', () => {});
  h.stdout!.on('data', (d) => {
    buf += String(d); let n: number;
    while ((n = buf.indexOf('\n')) >= 0) {
      const [id, v] = buf.slice(0, n).trim().split(' '); buf = buf.slice(n + 1);
      if (id === 'ready') ready = true;
      else waiting.get(Number(id))?.(v === 'same' || v === 'other' ? v : 'unknown');
    }
  });
  return h;
}
const windowsLookup: Lookup = (peers) => Promise.all(peers.map((p) => new Promise<Verdict>((resolve) => {
  helper ??= startHelper();
  const id = ++seq, done = (v: Verdict) => { clearTimeout(t); waiting.delete(id); if (!waiting.size) holdLoop(false); resolve(v); };
  const t = setTimeout(() => done('unknown'), ready ? 5000 : 30_000);   // o primeiro pedido espera o PowerShell compilar
  waiting.set(id, done); holdLoop(true);
  helper.stdin!.write(`${id} ${plainIp(p.address)} ${p.port} ${plainIp(p.localAddress)} ${p.localPort}\n`);
})));

export const systemLookup: Lookup = async (peers) => {
  const unknown = (): Verdict[] => peers.map(() => 'unknown');
  if (process.platform === 'win32') return windowsLookup(peers);
  const owners = ownerUids(); if (!owners) return unknown();
  if (process.platform === 'linux') {
    const read = (f: string) => fs.promises.readFile(f, 'utf8').catch(() => '');
    return linuxVerdicts((await Promise.all([read('/proc/net/tcp'), read('/proc/net/tcp6')])).join('\n'), peers, owners);
  }
  if (process.platform === 'darwin') {
    return new Promise((resolve) => execFile('/usr/sbin/lsof', ['-nP', '-b', '-w', '-iTCP', '-sTCP:ESTABLISHED', '-FpuPn'], { timeout: 5000, maxBuffer: 16_000_000 },
      (_e, out) => resolve(lsofVerdicts(String(out), peers, owners))));   // o lsof sai com erro por avisos: vale o que ele listou
  }
  return unknown();
};

/** Prova de que a identificação funciona aqui: OUTRO processo desta conta conecta num porta temporária e precisa ser reconhecido. */
export async function selfTest(lookup: Lookup = systemLookup): Promise<boolean> {
  if (process.platform !== 'win32' && !ownerUids()) return false;
  return new Promise<boolean>((resolve) => {
    let child: ChildProcess | null = null, peer: net.Socket | null = null, over = false;
    const srv = net.createServer();
    const done = (ok: boolean) => { if (over) return; over = true; clearTimeout(t); peer?.destroy(); child?.kill(); srv.close(); resolve(ok); };
    const t = setTimeout(() => done(false), 45_000);
    srv.on('error', () => done(false));
    srv.on('connection', (s) => {
      peer = s; s.on('error', () => {});
      void lookup([peerOf(s)!]).then((r) => done(r[0] === 'same'), () => done(false));
    });
    srv.listen(0, '127.0.0.1', () => {
      const port = (srv.address() as net.AddressInfo).port;
      child = process.platform === 'darwin'
        ? spawn('/usr/bin/nc', ['127.0.0.1', String(port)], { stdio: ['pipe', 'ignore', 'ignore'] })   // a entrada fica aberta: a conexão dura até o fim da prova
        : spawn(process.execPath, ['-e', `require('net').connect(${port},'127.0.0.1').on('error',()=>{});setTimeout(()=>{},60000)`], { stdio: 'ignore', windowsHide: true, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } });
      child.on('error', () => done(false));
    });
  });
}

export function peerOf(s: net.Socket): Peer | null {
  const { remoteAddress: address, remotePort: port, localAddress, localPort } = s;
  return address && port && localAddress && localPort ? { address, port, localAddress, localPort } : null;
}

/** Chave do dono: criada uma vez, legível só pela conta. */
export function ownerKey(file = KEY_FILE): string {
  try { const t = fs.readFileSync(file, 'utf8').trim(); if (t.length >= 20) { try { fs.chmodSync(file, 0o600); } catch { /* sistema sem permissões POSIX */ } return t; } } catch { /* cria abaixo */ }
  const t = crypto.randomBytes(24).toString('base64url');
  fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, t, { mode: 0o600 }); fs.chmodSync(file, 0o600);
  return t;
}

export type Access = {
  /** O pedido desta conexão pode usar as rotas locais? */
  allowed(socket: net.Socket, headers: http.IncomingHttpHeaders): Promise<boolean>;
  /** Cookie (cabeçalho Set-Cookie) para quem digitou a chave certa no navegador, ou null. */
  login(key: string): string | null;
  /** true = a identificação não funciona aqui e o acesso local está aberto a qualquer conta (como antes). */
  open(): boolean;
  /** Roda a prova ao iniciar (no Windows também já deixa o auxiliar pronto). */
  warm(): Promise<boolean>;
};

export function createAccess(o: { lookup?: Lookup; test?: () => Promise<boolean>; keyFile?: string; retryMs?: number } = {}): Access {
  const lookup = o.lookup ?? systemLookup, test = o.test ?? (() => selfTest(lookup)), retryMs = o.retryMs ?? 30_000;
  const key = ownerKey(o.keyFile);
  const session = crypto.createHmac('sha256', key).update('cookie').digest('base64url');
  const eq = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && crypto.timingSafeEqual(x, y); };
  const hasKey = (h: http.IncomingHttpHeaders): boolean => eq(String(h[KEY_HEADER] ?? ''), key)
    || String(h.cookie ?? '').split(';').some((c) => { const [n, v] = c.trim().split('='); return n === COOKIE && eq(v ?? '', session); });

  // prova: depois de passar uma vez, vale até o fim (quem não for reconhecido é recusado); enquanto não passa, repete no máximo a cada retryMs
  let works = false, failedAt = 0, running: Promise<boolean> | null = null;
  const healthy = (): Promise<boolean> => {
    if (works) return Promise.resolve(true);
    if (running) return running;
    if (failedAt && Date.now() - failedAt < retryMs) return Promise.resolve(false);
    return (running = test().catch(() => false).then((ok) => {
      running = null; works = ok;
      if (!ok) { if (!failedAt) console.log('[acesso] AVISO: não consegui identificar de qual conta vêm as conexões locais neste computador; o acesso local continua aberto a qualquer conta dele (ver SECURITY.md)'); failedAt = Date.now(); }
      return ok;
    }));
  };

  // perguntas juntadas em lotes: uma consulta ao sistema por vez, com todas as conexões que chegaram enquanto a anterior rodava
  let queue: { peer: Peer; done: (v: Verdict) => void }[] = [], busy = false;
  const pump = async () => {
    busy = true; await null;
    while (queue.length) {
      const batch = queue.splice(0);
      const r: Verdict[] = await lookup(batch.map((b) => b.peer)).catch(() => []);
      batch.forEach((b, i) => b.done(r[i] ?? 'unknown'));
    }
    busy = false;
  };
  const identify = (peer: Peer) => new Promise<Verdict>((done) => { queue.push({ peer, done }); if (!busy) void pump(); });
  const seen = new WeakMap<net.Socket, Promise<Verdict>>();   // por conexão: o dono de um socket não muda

  return {
    async allowed(socket, headers) {
      if (hasKey(headers)) return true;
      // já se sabe que aqui não funciona: não faz ninguém esperar por uma consulta (a prova repete por trás, no máximo a cada retryMs)
      if (!works && failedAt) { void healthy(); return true; }
      let v = seen.get(socket);
      if (!v) {
        const peer = peerOf(socket); if (!peer) return false;
        seen.set(socket, (v = identify(peer)));
      }
      const got = await v;
      if (got === 'same') return true;
      if (got === 'other') return false;
      seen.delete(socket);   // desconhecido não fica guardado
      return !(await healthy());
    },
    login: (typed) => (eq(typed.trim(), key) ? `${COOKIE}=${session}; HttpOnly; SameSite=Strict; Path=/; Max-Age=31536000` : null),
    open: () => !works && failedAt > 0,
    warm: healthy,
  };
}

let shared: Access | null = null;
/** A instância do servidor (HTTP e o WebSocket dos plugins usam a mesma). */
export const defaultAccess = (): Access => (shared ??= createAccess());
