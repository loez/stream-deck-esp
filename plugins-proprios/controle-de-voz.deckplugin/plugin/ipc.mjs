// IPC local do app Discord (socket Unix ou pipe do Windows): quadros [opcode int32 LE][tamanho int32 LE][JSON].
import net from 'node:net';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

export const OP = { HANDSHAKE: 0, FRAME: 1, CLOSE: 2, PING: 3, PONG: 4 };
const MAX_FRAME = 8 * 1024 * 1024;

export function encode(op, data) {
  const body = Buffer.from(JSON.stringify(data)), head = Buffer.alloc(8);
  head.writeInt32LE(op, 0); head.writeInt32LE(body.length, 4);
  return Buffer.concat([head, body]);
}

/** Caminhos onde o Discord pode estar ouvindo. Com DECK_DISCORD_IPC definida (testes) vale SÓ ela. */
export function ipcPaths(env = process.env, platform = process.platform) {
  if (env.DECK_DISCORD_IPC !== undefined) return env.DECK_DISCORD_IPC ? [env.DECK_DISCORD_IPC] : [];
  const n = [...Array(10).keys()];
  if (platform === 'win32') return n.map((i) => `\\\\?\\pipe\\discord-ipc-${i}`);
  const p = path.posix;
  const bases = [...new Set([env.XDG_RUNTIME_DIR, env.TMPDIR, env.TMP, env.TEMP, '/tmp'].filter((d) => d && p.isAbsolute(d)).map((d) => p.join(d, '.')))];
  const subs = platform === 'linux' ? ['', 'snap.discord', 'app/com.discordapp.Discord', 'app/com.discordapp.DiscordCanary', 'app/com.discordapp.DiscordPTB', 'app/dev.vencord.Vesktop'] : [''];
  return bases.flatMap((base) => subs.flatMap((sub) => n.map((i) => p.join(base, sub, `discord-ipc-${i}`))));
}

const fail = (code, message = String(code)) => Object.assign(new Error(message), { code });
const open = (file) => new Promise((resolve, reject) => {
  const s = net.connect(file);
  s.once('connect', () => { s.removeAllListeners('error'); resolve(s); });
  s.once('error', reject);
});

export class Ipc {
  constructor(socket, clientId, { onEvent, onClose }) {
    this.socket = socket; this.clientId = clientId; this.closed = false; this.buffer = Buffer.alloc(0); this.pending = new Map();
    this.onEvent = onEvent; this.onClose = onClose; this.reason = null;
    socket.on('data', (d) => this._data(d));
    socket.on('error', () => {});
    socket.on('close', () => this._closed());
  }

  /** Abre o primeiro socket que aceitar e faz o handshake. `onSocket` avisa que houve uma conexão de verdade (conta no limite do Discord). */
  static async connect(clientId, { paths = ipcPaths(), onSocket, onEvent, onClose, timeout = 10_000 } = {}) {
    let socket = null;
    for (const file of paths) { try { socket = await open(file); break; } catch { /* tenta o próximo */ } }
    if (!socket) throw fail('offline');
    onSocket?.();
    const ipc = new Ipc(socket, clientId, { onEvent, onClose });
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => { ipc.close(); reject(fail('timeout')); }, timeout);
      ipc.ready = (err) => { clearTimeout(timer); ipc.ready = null; if (err) reject(err); else resolve(); };
      socket.write(encode(OP.HANDSHAKE, { v: 1, client_id: clientId }));
    });
    return ipc;
  }

  request(cmd, args = {}, { evt, timeout = 10_000 } = {}) {
    if (this.closed) return Promise.reject(fail('closed'));
    const nonce = randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(nonce); reject(fail('timeout')); }, timeout);
      this.pending.set(nonce, { resolve, reject, timer });
      this.socket.write(encode(OP.FRAME, { cmd, args, nonce, ...(evt ? { evt } : {}) }));
    });
  }

  _data(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    while (!this.closed && this.buffer.length >= 8) {
      const op = this.buffer.readInt32LE(0), size = this.buffer.readInt32LE(4);
      if (size < 0 || size > MAX_FRAME) return this.close();
      if (this.buffer.length < 8 + size) return;
      const body = this.buffer.subarray(8, 8 + size); this.buffer = this.buffer.subarray(8 + size);
      let data; try { data = JSON.parse(body.toString('utf8')); } catch { return this.close(); }
      this._frame(op, data);
    }
  }

  _frame(op, m) {
    if (op === OP.PING) return void this.socket.write(encode(OP.PONG, m));
    if (op === OP.CLOSE) { this.reason = m?.code ?? null; return this.close(); }
    if (op !== OP.FRAME || !m) return;
    if (m.cmd === 'DISPATCH') {
      if (m.evt === 'READY') this.ready?.();
      else this.onEvent?.(m.evt, m.data || {});
      return;
    }
    const p = this.pending.get(m.nonce); if (!p) return;
    this.pending.delete(m.nonce); clearTimeout(p.timer);
    if (m.evt === 'ERROR') p.reject(fail(Number(m.data?.code) || 1000, String(m.data?.message || 'erro')));
    else p.resolve(m.data);
  }

  _closed() {
    if (this.done) return;
    this.closed = true; this.done = true;
    const err = fail(this.reason ?? 'closed');
    for (const p of this.pending.values()) { clearTimeout(p.timer); p.reject(err); }
    this.pending.clear();
    this.ready?.(err);
    this.onClose?.(this);
  }

  close() { this.closed = true; this.socket.destroy(); }
  /** Fecha depois de mandar o que falta (encerramento do plugin). */
  end(done) { this.closed = true; this.socket.end(done); }
}
