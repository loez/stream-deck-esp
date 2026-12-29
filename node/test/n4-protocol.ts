// Testes do N4: protocolo (bytes puros). Nada aqui toca no USB.
import assert from 'node:assert/strict';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import * as P from '../src/n4/protocol.ts';
import { encodeInputForTest } from '../src/n4/mock.ts';
import type { DeviceEvent, Surface } from '../src/n4/types.ts';

let n = 0, fail = 0;
const check = async (name: string, f: () => unknown) => { n++; try { await f(); } catch (e) { fail++; console.error(`FALHOU ${name}:`, (e as Error).message); } };
const head = (b: Buffer, len: number) => b.subarray(1, 1 + len).toString('hex');
const hex = (s: string, ...tail: number[]) => Buffer.concat([Buffer.from(s, 'latin1'), Buffer.from(tail)]).toString('hex');
const golden = (name: string, b: Buffer, want: string) => check(name, () => {
  assert.equal(b.length, 1025); assert.equal(b[0], 0);
  assert.equal(head(b, want.length / 2), want);
  assert.ok(b.subarray(1 + want.length / 2).every((x) => x === 0), 'preenchido com zero');
  P.assertAllowed(b);
});

await golden('DIS', P.wakeScreen(), hex('CRT\0\0DIS'));
await golden('LIG', P.brightness(50), hex('CRT\0\0LIG', 0, 0, 50));
await golden('LIG limitado', P.brightness(300), hex('CRT\0\0LIG', 0, 0, 100));
await golden('STP', P.commit(), hex('CRT\0\0STP'));
await golden('CLE tecla', P.clearSurface(11), hex('CRT\0\0CLE', 0, 0, 0, 11));
await golden('CLE tudo', P.clearSurface(0xff), hex('CRT\0\0CLE', 0, 0, 0, 0xff));
await golden('CLE DC', P.disconnect(), hex('CRT\0\0CLE', 0, 0, 0x44, 0x43));
await golden('CONNECT', P.keepalive(), hex('CRT\0\0CONNECT'));
await golden('HAN', P.standby(), hex('CRT\0\0HAN'));
await golden('LBLIG', P.ledBrightness(30), hex('CRT\0\0LBLIG', 30));
await golden('SETLB', P.ledColors([0x010203, null, 0xff0000, 0x00ff00]), hex('CRT\0\0SETLB', 1, 2, 3, 0, 0, 0, 255, 0, 0, 0, 255, 0));

await check('lista branca recusa o que persiste', () => {
  for (const name of ['LOG', 'QUCMD', 'LMOD', 'LLUM', 'COLOR', 'CPOS', 'CHECK', 'MOD', 'BGPIC', 'BGCLE', 'DELED', 'UPG']) {
    const b = Buffer.alloc(1025); b.write(`CRT\0\0${name}`, 1, 'latin1');
    assert.throws(() => P.assertAllowed(b), name);
  }
  const cle = Buffer.from(P.clearSurface(1)); cle[12] = 5; assert.throws(() => P.assertAllowed(cle));
  assert.throws(() => P.assertAllowed(Buffer.alloc(1025)));
  assert.throws(() => P.assertAllowed(P.commit().subarray(0, 512)));
});

await check('ids de imagem', () => {
  assert.deepEqual(Array.from({ length: 10 }, (_, i) => P.imageId({ kind: 'key', i })), [11, 12, 13, 14, 15, 6, 7, 8, 9, 10]);
  assert.deepEqual([0, 1, 2, 3].map((i) => P.imageId({ kind: 'zone', i })), [1, 2, 3, 4]);
  assert.throws(() => P.imageId({ kind: 'key', i: 10 })); assert.throws(() => P.imageId({ kind: 'zone', i: 4 }));
});

await check('BAT + blocos', () => {
  const jpeg = Buffer.alloc(2500, 7); jpeg.set([0xff, 0xd8]); jpeg.set([0xff, 0xd9], 2498);
  const { header, chunks } = P.imageReports(12, jpeg);
  assert.equal(head(header, 13), hex('CRT\0\0BAT', 0, 0, 0x09, 0xc4, 12));
  assert.equal(chunks.length, 3); assert.ok(chunks.every((c) => c.length === 1025 && c[0] === 0));
  assert.ok(Buffer.concat(chunks.map((c) => c.subarray(1))).subarray(0, 2500).equals(jpeg));
  assert.ok(chunks[2]!.subarray(1 + 452).every((x) => x === 0));
  assert.throws(() => P.imageReports(12, jpeg.subarray(0, 2000)), 'truncado');
  assert.throws(() => P.imageReports(5, jpeg));
  const big = Buffer.alloc(9001); big.set([0xff, 0xd8]); big.set([0xff, 0xd9], 8999); assert.throws(() => P.imageReports(12, big));
});

await check('imagem girada 180°, sem espelhar', async () => {
  for (const s of [{ kind: 'key', i: 0 }, { kind: 'zone', i: 0 }] as Surface[]) {
    const w = s.kind === 'key' ? 112 : 176, h = 112, cv = createCanvas(w, h), c = cv.getContext('2d');
    c.fillStyle = '#000'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#f00'; c.fillRect(0, 0, 32, 32);        // canto superior esquerdo
    c.fillStyle = '#0f0'; c.fillRect(w - 32, 0, 32, 32);   // canto superior direito
    const out = await loadImage(P.encodeImage(s, { w, h, data: c.getImageData(0, 0, w, h).data }));
    assert.deepEqual([out.width, out.height], [w, h]);
    const o = createCanvas(w, h).getContext('2d'); o.drawImage(out, 0, 0);
    const px = (x: number, y: number) => { const d = o.getImageData(x, y, 1, 1).data; return d[0]! > 150 ? 'R' : d[1]! > 150 ? 'G' : '.'; };
    assert.equal(px(w - 16, h - 16), 'R'); assert.equal(px(16, h - 16), 'G'); assert.equal(px(16, 16), '.');
  }
});
await check('ruído cabe em 9000 bytes; tamanho errado é recusado', () => {
  const data = new Uint8ClampedArray(176 * 112 * 4); let x = 1;
  for (let i = 0; i < data.length; i++) { x = (x * 48271) % 0x7fffffff; data[i] = i % 4 === 3 ? 255 : x & 255; }
  const j = P.encodeImage({ kind: 'zone', i: 1 }, { w: 176, h: 112, data });
  assert.ok(j.length <= 9000 && j[0] === 0xff && j[j.length - 1] === 0xd9, String(j.length));
  assert.throws(() => P.encodeImage({ kind: 'key', i: 0 }, { w: 176, h: 112, data }));
});

const raw = (code: number, state = 0) => { const b = Buffer.alloc(512); b.write('ACK', 0); b.write('OK', 5); b[9] = code; b[10] = state; return b; };
await check('entradas: cada código', () => {
  for (let c = 1; c <= 10; c++) { assert.deepEqual(P.decodeInput(raw(c, 1)), { t: 'key', i: c - 1, down: true }); assert.deepEqual(P.decodeInput(raw(c, 0)), { t: 'key', i: c - 1, down: false }); }
  [[0xa0, 0xa1], [0x50, 0x51], [0x90, 0x91], [0x70, 0x71]].forEach(([l, r], i) => { assert.deepEqual(P.decodeInput(raw(l!)), { t: 'dialTurn', i, delta: -1 }); assert.deepEqual(P.decodeInput(raw(r!)), { t: 'dialTurn', i, delta: 1 }); });
  [0x37, 0x35, 0x33, 0x36].forEach((c, i) => assert.deepEqual(P.decodeInput(raw(c, 1)), { t: 'dialPress', i, down: true }));
  [0x40, 0x41, 0x42, 0x43].forEach((c, i) => assert.deepEqual(P.decodeInput(raw(c)), { t: 'zoneTap', i }));
  assert.deepEqual(P.decodeInput(raw(0x38)), { t: 'swipe', dir: 'right' });
  assert.deepEqual(P.decodeInput(raw(0x39)), { t: 'swipe', dir: 'left' });
});
await check('entradas: ida e volta do mock, e ARX', () => {
  const all: DeviceEvent[] = [{ t: 'key', i: 9, down: true }, { t: 'zoneTap', i: 2 }, { t: 'swipe', dir: 'left' }, { t: 'swipe', dir: 'right' }, { t: 'dialPress', i: 3, down: false }, { t: 'dialTurn', i: 2, delta: -1 }, { t: 'touch', x: 693, y: 40 }];
  for (const e of all) assert.deepEqual(P.decodeInput(encodeInputForTest(e)), e);
});
await check('entradas ignoradas', () => {
  for (const b of [Buffer.alloc(0), Buffer.alloc(512), raw(0).subarray(0, 8), raw(0, 0), raw(0, 1), raw(0xff), raw(0xb1), raw(0x40, 1), raw(0xa1, 1), raw(1, 2), raw(0x0b, 1)]) assert.equal(P.decodeInput(b), null);
});

await check('regra udev cobre todo produto que o código aceita', async () => {
  const rules = (await import('node:fs')).readFileSync(new URL('../../tools/99-mirabox.rules', import.meta.url), 'utf8');
  for (const id of P.PRODUCT_IDS) assert.ok(rules.includes(`ATTRS{idProduct}=="${id.toString(16).padStart(4, '0')}"`), id.toString(16));
});

console.log(`${n} verificações, ${fail} falha(s)`);
process.exit(fail ? 1 : 0);
