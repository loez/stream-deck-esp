// ZIP (deflate do zlib do Node, sem dependência; busybox unzip no aparelho) com a proteção que o aparelho exige: o ZIP sai em relatórios de 1024 bytes e o 1º byte de cada
// relatório de continuação (deslocamentos 1016 + 1024k do ZIP) não pode ser 0x00 nem 0x7c. Um pad.txt de tamanho crescente, como PRIMEIRA entrada,
// desloca tudo até nenhuma fronteira cair num desses bytes. Se nenhum deslocamento servir (dados periódicos), troca o nível de compressão.
import { crc32, deflateRawSync } from 'node:zlib';

export type ZipEntry = { name: string; data: Buffer };
/** Bytes do primeiro relatório depois do cabeçalho de 8, e tamanho dos demais. */
export const FIRST = 1016, BLOCK = 1024;
const DOS_DATE = 0x21;   // 1980-01-01: ZIP reproduzível

type Ready = { name: Buffer; data: Buffer; size: number; method: number; crc: number };   // data: como vai no arquivo; size: descomprimido
const ready = (e: ZipEntry, level: number | null): Ready => ({
  name: Buffer.from(e.name, 'utf8'), data: level === null ? e.data : deflateRawSync(e.data, { level }), size: e.data.length, method: level === null ? 0 : 8, crc: crc32(e.data) >>> 0,
});

function assemble(entries: Ready[]): Buffer {
  const parts: Buffer[] = [], central: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    const l = Buffer.alloc(30);
    l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(20, 4); l.writeUInt16LE(e.method, 8); l.writeUInt16LE(DOS_DATE, 12);
    l.writeUInt32LE(e.crc, 14); l.writeUInt32LE(e.data.length, 18); l.writeUInt32LE(e.size, 22); l.writeUInt16LE(e.name.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(e.method, 10); c.writeUInt16LE(DOS_DATE, 14);
    c.writeUInt32LE(e.crc, 16); c.writeUInt32LE(e.data.length, 20); c.writeUInt32LE(e.size, 24); c.writeUInt16LE(e.name.length, 28); c.writeUInt32LE(offset, 42);
    parts.push(l, e.name, e.data); central.push(c, e.name);
    offset += 30 + e.name.length + e.data.length;
  }
  const dir = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, dir, end]);
}

/** As fronteiras de relatório deste ZIP são seguras? (também evita terminar exatamente na borda) */
export function zipIsSafe(zip: Buffer): boolean {
  for (let o = FIRST; o < zip.length; o += BLOCK) if (zip[o] === 0 || zip[o] === 0x7c) return false;
  return (zip.length + BLOCK - FIRST) % BLOCK !== 0;
}

/** pad.txt (primeiro, sem compressão: 1 byte a mais = 1 byte de deslocamento) + entradas + uma entrada descartável no fim (há relato de a última se perder). */
export function buildZip(entries: ZipEntry[]): Buffer {
  const all = [...entries, { name: 'end.txt', data: Buffer.from('end') }];
  for (const level of [6, 9, 1, 4]) {
    const rest = all.map((e) => ready(e, level));
    for (let pad = 1; pad <= 1536; pad++) {
      const zip = assemble([ready({ name: 'pad.txt', data: Buffer.alloc(pad, 'x') }, null), ...rest]);
      if (zipIsSafe(zip)) return zip;
    }
  }
  throw new Error('não foi possível montar o ZIP com fronteiras seguras');
}
