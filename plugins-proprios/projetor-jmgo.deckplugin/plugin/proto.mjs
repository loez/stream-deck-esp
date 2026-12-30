// Mensagens do "Android TV Remote" v2: protobuf precedido pelo tamanho (varint). Só o necessário, sem bibliotecas.
// Os números dos campos são os do protocolo como o publica o projeto androidtv-remote (MIT): https://github.com/louis49/androidtv-remote

export function varint(n) {
  const out = [];
  let v = n >>> 0;
  while (v > 127) { out.push((v & 127) | 128); v >>>= 7; }
  out.push(v);
  return Buffer.from(out);
}
/** Campos: [número, inteiro | texto | Buffer | lista de campos (mensagem interna)]. Inteiro 0 é omitido (proto3). */
export function encode(fields) {
  return Buffer.concat(fields.map(([no, value]) => {
    if (typeof value === 'number') return value ? Buffer.concat([varint(no << 3), varint(value)]) : Buffer.alloc(0);
    const body = Array.isArray(value) ? encode(value) : Buffer.from(value);
    return Buffer.concat([varint((no << 3) | 2), varint(body.length), body]);
  }));
}
export const frame = (fields) => { const body = encode(fields); return Buffer.concat([varint(body.length), body]); };

function readVarint(buf, at) {
  let value = 0, shift = 0;
  for (let i = at; i < buf.length && i < at + 10; i++) {
    if (shift < 32) value += (buf[i] & 127) * 2 ** shift;
    shift += 7;
    if (!(buf[i] & 128)) return [value, i + 1];
  }
  return null;
}
/** Mensagem -> Map(número -> inteiro | Buffer). Lança se estiver truncada. */
export function decode(buf) {
  const out = new Map();
  let at = 0;
  while (at < buf.length) {
    const tag = readVarint(buf, at);
    if (!tag) throw new Error('mensagem truncada');
    const no = Math.floor(tag[0] / 8), wire = tag[0] % 8;
    at = tag[1];
    if (wire === 0) {
      const v = readVarint(buf, at);
      if (!v) throw new Error('mensagem truncada');
      out.set(no, v[0]); at = v[1];
    } else if (wire === 2) {
      const len = readVarint(buf, at);
      if (!len || len[1] + len[0] > buf.length) throw new Error('mensagem truncada');
      out.set(no, buf.subarray(len[1], len[1] + len[0])); at = len[1] + len[0];
    } else if (wire === 5) at += 4;
    else if (wire === 1) at += 8;
    else throw new Error('tipo de campo desconhecido');
  }
  return out;
}

const MAX = 64 * 1024;
/** Junta pedaços do socket e chama `onMessage(Map)` para cada mensagem completa. */
export function reader(onMessage, onError) {
  let pending = Buffer.alloc(0);
  return (chunk) => {
    pending = Buffer.concat([pending, chunk]);
    try {
      for (;;) {
        const head = readVarint(pending, 0);
        if (!head) return;
        if (head[0] > MAX) throw new Error('mensagem grande demais');
        if (pending.length < head[1] + head[0]) return;
        const body = pending.subarray(head[1], head[1] + head[0]);
        pending = pending.subarray(head[1] + head[0]);
        onMessage(decode(body));
      }
    } catch (e) { pending = Buffer.alloc(0); onError?.(e); }
  };
}
