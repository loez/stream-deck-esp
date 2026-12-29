// Testes do D200: protocolo e ZIP (funções puras; nada toca no USB).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { crc32, inflateRawSync } from 'node:zlib';
import { loadImage, createCanvas } from '@napi-rs/canvas';
import * as P from '../src/d200/protocol.ts';
import { buildZip, zipIsSafe } from '../src/d200/zip.ts';
import { encodeInfoForTest, encodeInputForTest } from '../src/d200/mock.ts';
import type { Rgba } from '../src/d200/types.ts';

let n = 0, fail = 0;
const check = async (name: string, f: () => unknown) => { n++; try { await f(); } catch (e) { fail++; console.error(`FALHOU ${name}:`, (e as Error).stack); } };
const noise = (w: number, h: number): Rgba => { let s = 7; const data = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < data.length; i++) { s = (Math.imul(s, 1103515245) + 12345) >>> 0; data[i] = (i & 3) === 3 ? 255 : s >>> 24; } return { w, h, data }; };

/** Lê um ZIP "store" pelo diretório central, conferindo o CRC. */
function unzip(z: Buffer): Map<string, Buffer> {
  const end = z.length - 22; assert.equal(z.readUInt32LE(end), 0x06054b50);
  const out = new Map<string, Buffer>(); let o = z.readUInt32LE(end + 16);
  for (let k = 0; k < z.readUInt16LE(end + 10); k++) {
    assert.equal(z.readUInt32LE(o), 0x02014b50);
    const size = z.readUInt32LE(o + 20), len = z.readUInt16LE(o + 28), at = z.readUInt32LE(o + 42), name = z.toString('utf8', o + 46, o + 46 + len);
    const raw = z.subarray(at + 30 + len, at + 30 + len + size), data = z.readUInt16LE(o + 10) === 8 ? inflateRawSync(raw) : raw; assert.equal(crc32(data) >>> 0, z.readUInt32LE(o + 16));
    out.set(name, data); o += 46 + len;
  }
  return out;
}

await check('comandos: bytes e lista branca', () => {
  const b = P.brightness(27);
  assert.equal(b.length, 1025); assert.equal(b.subarray(0, 11).toString('hex'), '007c7c000a020000003237');
  assert.equal(P.brightness(250).toString('latin1', 9, 12), '100');
  assert.equal(P.getInfo().subarray(0, 9).toString('hex'), '007c7c000300000000');
  assert.equal(P.smallWindow(new Date(2026, 0, 1, 9, 5, 3)).toString('latin1', 9, 29), '2|0|0|09:05:03|0|24H');
  assert.equal(P.standbyOff().subarray(0, 10).toString('hex'), '007c7c001a0100000030');
  for (const r of [b, P.standbyOff(), P.getInfo(), P.smallWindow(), P.labelStyle(), ...P.zipReports(1, buildZip([])).slice(0, 1), P.zipReports(0x000d, buildZip([]))[0]!]) P.assertAllowed(r);
});
await check('todos os outros comandos (0x0000..0x01ff e o resto) são recusados', () => {
  const ok = new Set([1, 3, 6, 0xa, 0xb, 0xd, 0x1a]);
  for (let cmd = 0; cmd <= 0xffff; cmd++) {
    const r = Buffer.alloc(1025); r[1] = r[2] = 0x7c; r.writeUInt16BE(cmd, 3);
    if (cmd === 0x1a) r.set([1, 0, 0, 0, 0x30], 5);
    if (ok.has(cmd)) { P.assertAllowed(r); continue; }
    let refused = false; try { P.assertAllowed(r); } catch { refused = true; }
    assert.ok(refused, `passou o comando ${cmd}`);
  }
  assert.throws(() => P.assertAllowed(Buffer.alloc(1025)));
  assert.throws(() => P.zipReports(0x000c as 1, buildZip([])));
});
await check('espera própria: só o "0", tamanho 1', () => {
  const make = (size: number, text: string) => { const r = Buffer.from(P.standbyOff()); r.writeUInt32LE(size, 5); r.fill(0, 9); r.write(text, 9); return r; };
  P.assertAllowed(make(1, '0'));
  for (const [size, text] of [[0, ''], [1, '1'], [2, '00'], [2, '05'], [2, '0'], [3, '600']] as const) assert.throws(() => P.assertAllowed(make(size, text)), `${size} ${text}`);
});
await check('ZIP: fronteiras sem 0x00/0x7c, pad.txt primeiro, CRC, relatórios remontam o arquivo', () => {
  for (const [fill, size] of [[0, 5000], [0x7c, 9000], [0, 150_000]] as const) {
    const data = Buffer.alloc(size, 1); for (let i = 0; i < size; i += 3) data[i] = fill;
    const z = buildZip([{ name: 'a.bin', data }]);
    for (let o = 1016; o < z.length; o += 1024) assert.ok(z[o] !== 0 && z[o] !== 0x7c, `byte proibido em ${o}`);
    assert.notEqual((z.length + 8) % 1024, 0);
    assert.equal(z.toString('latin1', 30, 37), 'pad.txt');
    assert.ok(unzip(z).get('a.bin')!.equals(data)); assert.equal([...unzip(z).keys()].at(-1), 'end.txt');
    const r = P.zipReports(1, z);
    assert.ok(r.every((x) => x.length === 1025 && x[0] === 0));
    assert.equal(r[0]!.readUInt32LE(5), z.length);
    assert.ok(Buffer.concat([r[0]!.subarray(9), ...r.slice(1).map((x) => x.subarray(1))]).subarray(0, z.length).equals(z));
  }
});
await check('ZIP sem a proteção é recusado; todo tamanho de entrada sai seguro', () => {
  const bad = Buffer.alloc(3000, 1); bad[1016] = 0x7c;
  assert.ok(!zipIsSafe(bad)); assert.throws(() => P.zipReports(1, bad));
  assert.ok(!zipIsSafe(Buffer.alloc(1016, 1)));   // termina na borda
  for (let size = 700; size < 1100; size++) assert.ok(zipIsSafe(buildZip([{ name: 'a', data: Buffer.alloc(size) }])));
});
await check('unzip do sistema aceita o ZIP', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'd200-')), f = path.join(dir, 'p.zip');
  fs.writeFileSync(f, buildZip([{ name: 'manifest.json', data: Buffer.from('{}') }, { name: 'Images/a.png', data: Buffer.alloc(3000, 5) }]));
  try { execFileSync('unzip', ['-tq', f], { stdio: 'pipe' }); } catch (e) { if ((e as { code?: string }).code !== 'ENOENT') throw e; } finally { fs.rmSync(dir, { recursive: true }); }
});
await check('entradas: tecla, janela larga, informação com zeros, report id e lixo', () => {
  assert.deepEqual(P.decodeInput(encodeInputForTest({ t: 'key', i: 11, down: true })), { t: 'key', i: 11, down: true });
  assert.deepEqual(P.decodeInput(Buffer.concat([Buffer.from([0]), encodeInputForTest({ t: 'key', i: 13, down: false })])), { t: 'key', i: 13, down: false });
  const wide = encodeInputForTest({ t: 'key', i: 13, down: true }); wide[8] = 0xc8; assert.ok(P.decodeInput(wide));
  const knob = encodeInputForTest({ t: 'key', i: 2, down: true }); knob[10] = 2; assert.equal(P.decodeInput(knob), null);
  const out = encodeInputForTest({ t: 'key', i: 2, down: true }); out[9] = 14; assert.equal(P.decodeInput(out), null);
  assert.equal(P.decodeInput(Buffer.alloc(1024)), null); assert.equal(P.decodeInput(Buffer.from([0x7c, 0x7c])), null);
  const info = encodeInfoForTest({ SerialNumber: 'xxa044yy', Dversion: '5.3.6', DeviceType: 'D200', HardwareVersion: 'SSD210V100' });
  info.writeUInt32LE(0x3f6, 4);   // tamanho declarado maior que o JSON: o resto são zeros
  assert.deepEqual(P.decodeInput(info), { t: 'info', info: { serial: 'xxa044yy', firmware: '5.3.6', hardware: 'SSD210V100', deviceType: 'D200' } });
  assert.deepEqual([P.modelOf('..A044..'), P.modelOf('a015'), P.modelOf('a045'), P.modelOf('')], ['D200H', 'D200', 'D200X', 'D200']);
});
await check('imagens: tamanho exato, PNG/JPEG, transparência sobre preto, nome pelo conteúdo, limite', async () => {
  const a = P.encodeTile(0, noise(196, 196), 'png', 1_000_000), b = P.encodeTile(0, noise(196, 196), 'png', 1_000_000);
  assert.equal(a.name, b.name); assert.match(a.name, /^Images\/[0-9a-f]{16}\.png$/);
  assert.match(P.encodeTile(0, noise(196, 196), 'jpeg').name, /\.jpg$/);
  const small = P.encodeTile(13, noise(458, 196), 'png', 40_000); assert.match(small.name, /\.jpg$/); assert.ok(small.data.length <= 40_000);
  assert.throws(() => P.encodeTile(0, noise(112, 112))); assert.throws(() => P.encodeTile(14, noise(196, 196)));
  const clear = P.encodeTile(0, { w: 196, h: 196, data: new Uint8ClampedArray(196 * 196 * 4).map((_, i) => ((i & 3) === 3 ? 0 : 255)) });
  const img = await loadImage(clear.data), o = createCanvas(196, 196).getContext('2d'); o.drawImage(img, 0, 0);
  assert.deepEqual([...o.getImageData(5, 5, 1, 1).data], [0, 0, 0, 255]);
});
await check('manifest: coluna_linha, janela 3_2 no modo 2, sem 4_2', () => {
  const e = { name: 'Images/x.png', data: Buffer.from('x') };
  const entries = P.pageEntries([[13, e], [0, e], [11, e]]);
  const m = JSON.parse(entries[0]!.data.toString());
  assert.deepEqual(Object.keys(m).sort(), ['0_0', '1_2', '3_2']); assert.equal(m['3_2'].SmallViewMode, 2); assert.equal(m['0_0'].ViewParam[0].Font.ShowTitle, false);
  assert.equal(entries.length, 2); assert.throws(() => P.pageEntries([[0, e]]));
});

console.log(`${n} verificações, ${fail} falha(s)`);
process.exit(fail ? 1 : 0);
