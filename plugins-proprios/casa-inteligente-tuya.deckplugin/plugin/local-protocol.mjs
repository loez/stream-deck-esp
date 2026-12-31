// Protocolo local (LAN) da Tuya, versões 3.1 a 3.5: quadros, cifras e conteúdo. Só funções puras, com node:crypto.
// Escrito a partir do comportamento documentado no tinytuya (MIT, https://github.com/jasonacox/tinytuya); nenhum código foi copiado.
// Segurança: nenhum erro daqui leva chave, conteúdo ou quadro na mensagem (só um código curto).
import crypto from 'node:crypto';

export const CMD = { NEG_START: 3, NEG_RESP: 4, NEG_FINISH: 5, CONTROL: 7, STATUS: 8, HEART_BEAT: 9, DP_QUERY: 10, CONTROL_NEW: 13, DP_QUERY_NEW: 16, UPDATEDPS: 18, UDP: 0, UDP_NEW: 19, BROADCAST_34: 35, REQ_DEVINFO: 37 };
export const VERSIONS = ['3.1', '3.2', '3.3', '3.4', '3.5'];
const NO_VERSION_HEADER = new Set([CMD.DP_QUERY, CMD.DP_QUERY_NEW, CMD.UPDATEDPS, CMD.HEART_BEAT, CMD.NEG_START, CMD.NEG_RESP, CMD.NEG_FINISH]);
const P55 = 0x000055aa, S55 = 0x0000aa55, P66 = 0x00006699, S66 = 0x00009966;
export const MAX_LENGTH = 8192;   // maior campo "len" aceito: os aparelhos daqui mandam poucas centenas de bytes
export const UDP_KEY = crypto.createHash('md5').update('yGAdlopoPVldABfn').digest();

/** `code`: 'auth' (chave/decifragem), 'frame', 'connect', 'closed', 'timeout', 'refused', 'unvalid', 'host', 'unconfirmed', 'cancelled'. */
export class LocalError extends Error {
  constructor(code) { super(`local: ${code}`); this.code = code; }
}

const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
export const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n >>> 0); return b; };
export const hmac = (key, data) => crypto.createHmac('sha256', key).update(data).digest();

export function ecbEncrypt(key, data, pad = true) {
  const c = crypto.createCipheriv('aes-128-ecb', key, null);
  c.setAutoPadding(pad);
  return Buffer.concat([c.update(data), c.final()]);
}
export function ecbDecrypt(key, data) {
  try {
    const d = crypto.createDecipheriv('aes-128-ecb', key, null);
    return Buffer.concat([d.update(data), d.final()]);
  } catch { throw new LocalError('auth'); }
}

// ---------- quadros ----------
/** Quadro 55AA. `retcode` só nas respostas do aparelho; `hmacKey` (3.4) troca o CRC32 por HMAC-SHA256. */
export function encode55({ seq, cmd, payload, hmacKey, retcode }) {
  const body = retcode === undefined ? payload : Buffer.concat([u32(retcode), payload]);
  const head = Buffer.concat([u32(P55), u32(seq), u32(cmd), u32(body.length + (hmacKey ? 32 : 4) + 4)]);
  const data = Buffer.concat([head, body]);
  return Buffer.concat([data, hmacKey ? hmac(hmacKey, data) : u32(crc32(data)), u32(S55)]);
}

/** Quadro 6699 (3.5): AES-128-GCM, autenticando os bytes 4..18 do cabeçalho. */
export function encode66({ seq, cmd, payload, key, iv = crypto.randomBytes(12), retcode }) {
  const body = retcode === undefined ? payload : Buffer.concat([u32(retcode), payload]);
  const head = Buffer.alloc(18);
  head.writeUInt32BE(P66, 0); head.writeUInt32BE(seq >>> 0, 6); head.writeUInt32BE(cmd, 10); head.writeUInt32BE(12 + body.length + 16, 14);
  const c = crypto.createCipheriv('aes-128-gcm', key, iv);
  c.setAAD(head.subarray(4, 18));
  const enc = Buffer.concat([c.update(body), c.final()]);
  return Buffer.concat([head, iv, enc, c.getAuthTag(), u32(S66)]);
}

/** Confere integridade e abre um quadro inteiro. `fromDevice` = resposta do aparelho (traz retcode). */
export function decodeFrame(frame, { key, hmacKey, fromDevice = true } = {}) {
  if (frame.length < 24) throw new LocalError('frame');
  const prefix = frame.readUInt32BE(0);
  let seq, cmd, body;
  if (prefix === P55) {
    const sumLength = hmacKey ? 32 : 4, end = frame.length - 4 - sumLength;
    if (end < 16 || frame.readUInt32BE(frame.length - 4) !== S55) throw new LocalError('frame');
    seq = frame.readUInt32BE(4); cmd = frame.readUInt32BE(8);
    const data = frame.subarray(0, end), sum = frame.subarray(end, end + sumLength);
    if (!crypto.timingSafeEqual(sum, hmacKey ? hmac(hmacKey, data) : u32(crc32(data)))) throw new LocalError(hmacKey ? 'auth' : 'frame');
    body = frame.subarray(16, end);
  } else if (prefix === P66) {
    if (!key || frame.length < 18 + 12 + 16 + 4 || frame.readUInt32BE(frame.length - 4) !== S66) throw new LocalError('frame');
    seq = frame.readUInt32BE(6); cmd = frame.readUInt32BE(10);
    try {
      const d = crypto.createDecipheriv('aes-128-gcm', key, frame.subarray(18, 30), { authTagLength: 16 });
      d.setAAD(frame.subarray(4, 18));
      d.setAuthTag(frame.subarray(frame.length - 20, frame.length - 4));
      body = Buffer.concat([d.update(frame.subarray(30, frame.length - 20)), d.final()]);
    } catch { throw new LocalError('auth'); }
  } else throw new LocalError('frame');
  let retcode = 0;
  if (fromDevice && body.length >= 4) { retcode = body.readUInt32BE(0); body = body.subarray(4); }
  return { seq, cmd, retcode, payload: body };
}

/** Remonta quadros a partir do TCP (partidos ou colados) usando o campo de tamanho, com limite. */
export class FrameReader {
  constructor() { this.buf = Buffer.alloc(0); }
  push(chunk) {
    this.buf = Buffer.concat([this.buf, chunk]);
    const out = [];
    for (;;) {
      const at = [P55, P66].map((p) => this.buf.indexOf(u32(p))).filter((i) => i >= 0);
      if (!at.length) { this.buf = this.buf.subarray(Math.max(0, this.buf.length - 3)); return out; }
      this.buf = this.buf.subarray(Math.min(...at));
      const gcm = this.buf.readUInt32BE(0) === P66, head = gcm ? 18 : 16;
      if (this.buf.length < head) return out;
      const length = this.buf.readUInt32BE(head - 4);
      if (length > MAX_LENGTH || length < 8) throw new LocalError('frame');
      const total = head + length + (gcm ? 4 : 0);
      if (this.buf.length < total) return out;
      out.push(Buffer.from(this.buf.subarray(0, total)));
      this.buf = this.buf.subarray(total);
    }
  }
}

// ---------- conteúdo ----------
const versionHeader = (v) => Buffer.concat([Buffer.from(v), Buffer.alloc(12)]);
const stripHeader = (b) => (b.length >= 15 && b[0] === 0x33 && b[1] === 0x2e ? b.subarray(15) : b);   // "3.x" + 12 bytes (nem sempre zeros nas respostas)

/** Objeto -> conteúdo do quadro. `key` = local_key (até 3.3) ou chave de sessão (3.4); na 3.5 a cifra é a do quadro. */
export function encodePayload(version, cmd, object, key) {
  const json = Buffer.from(JSON.stringify(object));
  const withHeader = () => (NO_VERSION_HEADER.has(cmd) ? json : Buffer.concat([versionHeader(version), json]));
  if (version === '3.5') return withHeader();
  if (version === '3.4') return ecbEncrypt(key, withHeader());
  if (version === '3.1') {
    if (cmd !== CMD.CONTROL) return json;
    const b64 = ecbEncrypt(key, json).toString('base64');
    const sum = crypto.createHash('md5').update(`data=${b64}||lpv=3.1||`).update(key).digest('hex').slice(8, 24);
    return Buffer.from(`3.1${sum}${b64}`);
  }
  const enc = ecbEncrypt(key, json);
  return NO_VERSION_HEADER.has(cmd) ? enc : Buffer.concat([versionHeader(version), enc]);
}

/** Texto de recusa que o aparelho manda no lugar do JSON ("json obj data unvalid", "parse data error"...). */
const refusal = (b) => {
  const s = b.toString('latin1');
  return /^[\x20-\x7a\x7c\x7e]{4,80}$/.test(s) && !s.startsWith('{') && /error|unvalid|invalid/i.test(s) ? { error: /unvalid/i.test(s) ? 'unvalid' : 'refused' } : null;
};

function parseJson(b) {
  try {
    const j = JSON.parse(b.toString('utf8'));
    if (j && typeof j === 'object') return { json: j };
  } catch { /* a mensagem do JSON.parse leva um trecho do conteúdo: não sai daqui */ }
  throw new LocalError('auth');
}

/**
 * Conteúdo recebido -> { json, sealed } | { error } | {} (vazio). O que não decifra vira LocalError('auth').
 * `sealed` = veio cifrado com a chave (só quem a tem consegue produzir); na 3.1 as respostas podem vir abertas.
 */
export function decodePayload(version, payload, key) {
  if (!payload.length) return {};
  const plain = refusal(payload);
  if (plain) return plain;
  let body = payload, sealed = true;
  if (version === '3.4') body = stripHeader(ecbDecrypt(key, payload));
  else if (version === '3.5') body = stripHeader(payload);
  else if (version === '3.1') {
    sealed = body.subarray(0, 3).toString() === '3.1';
    if (sealed) body = ecbDecrypt(key, Buffer.from(body.subarray(19).toString('latin1'), 'base64'));
  } else {
    body = stripHeader(body);
    if (!body.length) return {};
    body = ecbDecrypt(key, body);
  }
  if (!body.length) return {};
  return refusal(body) || { ...parseJson(body), sealed };
}

// ---------- negociação da chave de sessão (3.4 e 3.5) ----------
export function sessionKey(version, localKey, clientNonce, deviceNonce) {
  const x = Buffer.from(clientNonce.map((b, i) => b ^ deviceNonce[i]));
  if (version === '3.4') return ecbEncrypt(localKey, x, false);
  const c = crypto.createCipheriv('aes-128-gcm', localKey, clientNonce.subarray(0, 12));
  return Buffer.concat([c.update(x), c.final()]);
}

// ---------- descoberta (UDP) ----------
/** Pedido de identificação da 3.5 (porta 7000). */
export function discoveryRequest(ip, iv) {
  return encode66({ seq: 0, cmd: CMD.REQ_DEVINFO, payload: Buffer.from(JSON.stringify({ from: 'app', ip })), key: UDP_KEY, iv });
}

/** Anúncio de aparelho (portas 6666, 6667 e 7000) -> { id, ip, version } ou null. */
export function decodeDiscovery(datagram) {
  try {
    if (datagram.length < 24 || datagram.length > 2048) return null;
    let body;
    if (datagram.readUInt32BE(0) === P66) {
      body = decodeFrame(datagram, { key: UDP_KEY, fromDevice: false }).payload;
      if (body[0] !== 0x7b) body = body.subarray(4);
    } else {
      body = decodeFrame(datagram).payload;
      if (body[0] !== 0x7b) body = ecbDecrypt(UDP_KEY, body);
    }
    const j = JSON.parse(body.toString('utf8').replace(/\0+$/, ''));
    if (j.from === 'app' || typeof j.gwId !== 'string') return null;   // pedidos de apps (inclusive o nosso) não são aparelhos
    return { id: j.gwId, ip: String(j.ip || ''), version: VERSIONS.includes(String(j.version)) ? String(j.version) : '' };
  } catch { return null; }
}
