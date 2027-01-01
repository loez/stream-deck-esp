// Conexão TCP com UM aparelho na rede local: abre sob demanda, negocia a sessão, uma operação por vez e fecha quando ocioso.
// Muitos aparelhos aceitam uma única conexão por vez, então ela não fica aberta à toa (o app do celular também precisa dela).
import net from 'node:net';
import crypto from 'node:crypto';
import { CMD, LocalError, FrameReader, encode55, encode66, decodeFrame, encodePayload, decodePayload, sessionKey, hmac, ecbEncrypt, ecbDecrypt } from './local-protocol.mjs';

const FALLBACK = ['3.3', '3.4', '3.5'];

/**
 * Só para os testes: DECK_TUYA_LAN="127.0.0.1:<tcp>,<udp>,<pedido>" prende TUDO a este computador.
 * Com a variável presente e em outro formato, o controle local fica desligado (nunca cai na rede de verdade).
 */
export function lanMode() {
  const v = process.env.DECK_TUYA_LAN;
  if (!v) return { test: false, tcp: 6668 };
  const m = /^127\.0\.0\.1:(\d+),(\d+),(\d+)$/.exec(v);
  return m ? { test: true, tcp: Number(m[1]), udp: Number(m[2]), request: Number(m[3]) } : { disabled: true };
}

/** Só endereços privados (RFC 1918): nada de mandar comando para fora da rede local. */
export function isPrivateIp(ip) {
  if (!net.isIPv4(ip)) return false;
  const [a, b] = ip.split('.').map(Number);
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}
export const allowedHost = (ip) => { const m = lanMode(); return m.disabled ? false : m.test ? ip === '127.0.0.1' : isPrivateIp(ip); };

const dpsOf = (json) => (json && !json.cid && !json.data?.cid ? json.dps || json.data?.dps : null);   // com "cid" é sub-aparelho de um hub
const now = () => Math.floor(Date.now() / 1000);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class LocalDevice {
  constructor({ id, key, host, version = '', onDps = () => {}, connectMs = 2000, replyMs = 2500, idleMs = 30_000, heartbeatMs = 9000 }) {
    Object.assign(this, { id, host, version, onDps, connectMs, replyMs, idleMs, heartbeatMs });
    this.key = Buffer.from(key, 'utf8');
    this.socket = null;
    this.waiters = [];
    this.chain = Promise.resolve();
    this.good = '';          // versão que funcionou
    this.device22 = false;   // aparelhos que só respondem à consulta feita pelo comando de controle
    this.seq = 1;
  }

  /**
   * Muda DPs ({ "1": true }). Até a 3.3 a confirmação pode vir vazia, e um quadro vazio qualquer um na rede forja:
   * o efeito é conferido numa resposta cifrada. `countdowns` = DPs que contam para baixo (o valor lido já diminuiu).
   */
  set(dps, { countdowns = [] } = {}) {
    return this.run(async (v) => {
      const cmd = v >= '3.4' ? CMD.CONTROL_NEW : CMD.CONTROL;
      const body = v >= '3.4' ? { protocol: 5, t: now(), data: { dps } } : { devId: this.id, uid: this.id, t: String(now()), dps };
      this.sealed = {};
      await this.request(v, cmd, body, (m) => m.cmd === cmd);
      if (v < '3.4') await this.confirm(v, dps, countdowns);
    });
  }

  async confirm(v, dps, countdowns) {
    const matches = (got) => Object.entries(dps).every(([id, want]) => (countdowns.includes(Number(id)) && want > 0
      ? got?.[id] <= want && got[id] >= want - 10 : got?.[id] === want));
    for (let attempt = 0; attempt < 3; attempt++) {
      if (matches(this.sealed)) return;   // o próprio aparelho já mandou o STATUS
      const m = await this.ask(v, Object.keys(dps));
      if (m.sealed && matches(dpsOf(m.json))) return;
      await sleep(300);
    }
    throw new LocalError('unconfirmed');
  }

  /** Lê os DPs atuais. `dpIds` só é usado nos aparelhos "device22". */
  query(dpIds) {
    return this.run(async (v) => dpsOf((await this.ask(v, dpIds)).json));
  }

  async ask(v, dpIds) {
    const once = () => {
      if (this.device22) {
        const dps = Object.fromEntries(dpIds.map((i) => [String(i), null]));
        const body = v >= '3.4' ? { protocol: 5, t: now(), data: { dps } } : { devId: this.id, uid: this.id, t: String(now()), dps };
        return this.request(v, CMD.CONTROL_NEW, body, (m) => (m.cmd === CMD.STATUS || m.cmd === CMD.CONTROL_NEW) && (!!dpsOf(m.json) || !!m.error || m.retcode !== 0));
      }
      const cmd = v >= '3.4' ? CMD.DP_QUERY_NEW : CMD.DP_QUERY;
      const body = v >= '3.4' ? {} : { gwId: this.id, devId: this.id, uid: this.id, t: String(now()) };
      return this.request(v, cmd, body, (m) => m.cmd === cmd && (!!dpsOf(m.json) || !!m.error || m.retcode !== 0));
    };
    try { return await once(); }
    catch (e) {
      if (e.code !== 'unvalid' || this.device22) throw e;
      this.device22 = true;
      return once();
    }
  }

  /** Pede ao aparelho que atualize medições (consumo); a resposta chega como STATUS. */
  refresh(dpIds) {
    return this.run(async (v) => { this.write(v, CMD.UPDATEDPS, { dpId: dpIds }); });
  }

  /** Descarta de vez: aborta o que está em andamento (inclusive a fila e as outras versões) e não reconecta. */
  dispose() {
    this.disposed = true;
    this.connecting?.destroy();
    this.close();
  }

  close() {
    clearTimeout(this.idleTimer);
    clearInterval(this.heartbeat);
    const s = this.socket;
    this.socket = null;
    this.session = null;
    s?.destroy();
    for (const w of this.waiters.splice(0)) w.reject(new LocalError('closed'));
  }

  /** Fila: uma operação por vez. Tenta a versão conhecida e, se o protocolo não bater, 3.3, 3.4 e 3.5. */
  run(op) {
    const job = this.chain.then(() => this.attempt(op));
    this.chain = job.catch(() => {});
    return job;
  }

  async attempt(op) {
    clearTimeout(this.idleTimer);
    const versions = [...new Set([this.good, this.version, ...FALLBACK].filter(Boolean))];
    if (this.socket) versions.unshift(this.socketVersion);   // conexão reaproveitada pode ter caído: repete na mesma versão
    let failure = new LocalError('connect'), auth = false;
    for (const v of versions) {
      if (this.disposed) throw new LocalError('cancelled');
      try {
        if (this.socket && this.socketVersion !== v) this.close();
        if (!this.socket) await this.open(v);
        const result = await op(v);
        this.good = v;
        this.idleTimer = setTimeout(() => this.close(), this.idleMs);
        return result;
      } catch (e) {
        this.close();
        if (this.disposed) throw new LocalError('cancelled');
        failure = e instanceof LocalError ? e : new LocalError('closed');
        auth ||= failure.code === 'auth';
        if (['connect', 'host', 'refused', 'unvalid', 'unconfirmed'].includes(failure.code)) break;   // sem rede, ou o aparelho respondeu: a versão não é o problema
      }
    }
    throw auth ? new LocalError('auth') : failure;
  }

  async open(version) {
    if (!allowedHost(this.host)) throw new LocalError('host');
    if (this.key.length !== 16) throw new LocalError('auth');
    await new Promise((resolve, reject) => {
      const s = net.connect({ host: this.host, port: lanMode().tcp });
      this.connecting = s;
      const timer = setTimeout(() => s.destroy(), this.connectMs);
      const reader = new FrameReader();
      s.once('connect', () => { clearTimeout(timer); if (this.disposed) return void s.destroy(); this.socket = s; this.socketVersion = version; this.session = null; resolve(); });
      s.on('error', () => {});
      s.on('close', () => { clearTimeout(timer); reject(new LocalError('connect')); if (this.socket === s) this.close(); });
      s.on('data', (chunk) => {
        if (this.socket !== s) return;
        try { for (const frame of reader.push(chunk)) this.receive(version, frame); }
        catch (e) { this.fail(e instanceof LocalError ? e : new LocalError('frame')); }
      });
    });
    if (version >= '3.4') await this.negotiate(version);
    if (this.disposed) throw new LocalError('cancelled');
    this.heartbeat = setInterval(() => { try { this.write(version, CMD.HEART_BEAT, { gwId: this.id, devId: this.id }); } catch { this.close(); } }, this.heartbeatMs);
  }

  fail(error) {
    const waiting = this.waiters.splice(0);
    for (const w of waiting) w.reject(error);
    this.close();
  }

  receive(version, frame) {
    if (!this.socket) return;
    const key = this.session || this.key;
    const m = decodeFrame(frame, { key, hmacKey: version === '3.4' ? key : undefined });
    if (m.cmd === CMD.NEG_RESP) m.raw = m.payload;
    else if (m.cmd !== CMD.HEART_BEAT) {
      Object.assign(m, decodePayload(version, m.payload, key));
      const dps = dpsOf(m.json);
      if (dps) { if (m.sealed) Object.assign((this.sealed ??= {}), dps); this.onDps(dps); }
    }
    const i = this.waiters.findIndex((w) => w.match(m));
    if (i < 0) return;
    const [w] = this.waiters.splice(i, 1);
    if (m.error) w.reject(new LocalError(m.error));
    else if (m.retcode !== 0) w.reject(new LocalError('refused'));
    else w.resolve(m);
  }

  wait(match) {
    return new Promise((resolve, reject) => {
      const w = {
        match,
        resolve: (m) => { clearTimeout(timer); resolve(m); },
        reject: (e) => { clearTimeout(timer); reject(e); },
      };
      const timer = setTimeout(() => { this.waiters = this.waiters.filter((x) => x !== w); reject(new LocalError('timeout')); }, this.replyMs);
      this.waiters.push(w);
    });
  }

  frame(version, cmd, payload) {
    const key = this.session || this.key, seq = this.seq++;
    if (version === '3.5') return encode66({ seq, cmd, payload, key });
    return encode55({ seq, cmd, payload, hmacKey: version === '3.4' ? key : undefined });
  }

  write(version, cmd, object) {
    if (!this.socket) throw new LocalError('closed');
    this.socket.write(this.frame(version, cmd, encodePayload(version, cmd, object, this.session || this.key)));
  }

  request(version, cmd, object, match) {
    const reply = this.wait(match);
    try { this.write(version, cmd, object); } catch (e) { this.fail(e); }
    return reply;
  }

  async negotiate(version) {
    const mine = crypto.randomBytes(16);
    const wrap = (b) => (version === '3.4' ? ecbEncrypt(this.key, b) : b);
    const reply = this.wait((m) => m.cmd === CMD.NEG_RESP);
    this.socket.write(this.frame(version, CMD.NEG_START, wrap(mine)));
    const m = await reply;
    const data = version === '3.4' ? ecbDecrypt(this.key, m.raw) : m.raw;
    if (data.length < 48 || !crypto.timingSafeEqual(data.subarray(16, 48), hmac(this.key, mine))) throw new LocalError('auth');
    const theirs = data.subarray(0, 16);
    if (!this.socket) throw new LocalError('closed');
    this.socket.write(this.frame(version, CMD.NEG_FINISH, wrap(hmac(this.key, theirs))));
    this.session = sessionKey(version, this.key, mine, theirs);
  }
}
