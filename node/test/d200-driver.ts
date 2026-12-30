// Testes do D200: driver e backend HID, só com transportes falsos (nada toca no USB).
import assert from 'node:assert/strict';
import { inflateRawSync } from 'node:zlib';
import { openD200 } from '../src/d200/driver.ts';
import type { D200Opts } from '../src/d200/driver.ts';
import { BusyError, findD200, loadHidBackend, officialAppRunning } from '../src/d200/hid.ts';
import type { HidModule } from '../src/d200/hid.ts';
import { encodeInfoForTest, encodeInputForTest, MockTransport, VirtualD200 } from '../src/d200/mock.ts';
import { assertAllowed } from '../src/d200/protocol.ts';
import type { D200Event, Rgba } from '../src/d200/types.ts';

let n = 0, fail = 0;
const check = async (name: string, f: () => unknown) => { n++; try { await f(); } catch (e) { fail++; console.error(`FALHOU ${name}:`, (e as Error).stack); } };
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const img = (i: number, v = 40): Rgba => { const w = i === 13 ? 458 : 196; return { w, h: 196, data: new Uint8ClampedArray(w * 196 * 4).fill(v) }; };
const noise = (i: number): Rgba => { const r = img(i); let s = i + 1; for (let p = 0; p < r.data.length; p++) { s = (Math.imul(s, 1103515245) + 12345) >>> 0; r.data[p] = s >>> 24; } return r; };

class Slow extends MockTransport {
  override async write(r: Buffer): Promise<void> { await sleep(1); await super.write(r); }
}
/** Entradas do ZIP (pelos cabeçalhos locais). */
function unzip(z: Buffer): Map<string, Buffer> {
  const out = new Map<string, Buffer>();
  for (let o = 0; z.readUInt32LE(o) === 0x04034b50;) {
    const size = z.readUInt32LE(o + 18), len = z.readUInt16LE(o + 26), raw = z.subarray(o + 30 + len, o + 30 + len + size);
    out.set(z.toString('utf8', o + 30, o + 30 + len), z.readUInt16LE(o + 8) === 8 ? inflateRawSync(raw) : raw);
    o += 30 + len + size;
  }
  return out;
}
type Sent = { cmd: number; text: string; keys: string[]; icons: Record<string, string>; bytes: number };
/** Relatórios -> comandos. Falha se algo fugir da lista branca, se um ZIP for interrompido ou se uma continuação parecer comando. */
function trace(writes: Buffer[]): Sent[] {
  const out: Sent[] = [];
  for (let i = 0; i < writes.length; i++) {
    const r = writes[i]!; assertAllowed(r);
    const cmd = r.readUInt16BE(3), size = r.readUInt32LE(5), chunks = Math.max(0, Math.ceil((size - 1016) / 1024));
    const rest = writes.slice(i + 1, i + 1 + chunks);
    assert.equal(rest.length, chunks, 'ZIP truncado');
    for (const c of rest) assert.ok(c.length === 1025 && c[0] === 0 && c[1] !== 0x7c && c[1] !== 0, 'continuação inválida ou intercalada');
    const data = Buffer.concat([r.subarray(9), ...rest.map((c) => c.subarray(1))]).subarray(0, size);
    let keys: string[] = [], icons: Record<string, string> = {};
    if (cmd === 1 || cmd === 0xd) {
      const files = unzip(data), m = JSON.parse(files.get('manifest.json')!.toString()) as Record<string, any>;
      keys = Object.keys(m); for (const k of keys) { icons[k] = m[k].ViewParam[0].Icon; assert.ok(files.has(icons[k]!), 'ícone ausente'); }
    }
    out.push({ cmd, text: cmd === 1 || cmd === 0xd ? '' : data.toString(), keys, icons, bytes: size });
    i += chunks;
  }
  return out;
}
const cmds = (w: Buffer[]) => trace(w).map((s) => s.cmd);
const fast: D200Opts = { drainMs: 5, zipGapMs: 0, keepaliveMs: 1_000_000 };
const open = async (o: D200Opts = {}, t: MockTransport = new MockTransport()) => {
  const d = await openD200(t, { ...fast, ...o });
  const events: D200Event[] = []; d.on((e) => events.push(e));
  t.writes.length = 0;
  return { t, d, events };
};

await check('abertura: relógio, info, espera, brilho e estilo; espera desligada; informação define o modelo', async () => {
  const t = new MockTransport(); setTimeout(() => t.inject(encodeInfoForTest({ SerialNumber: '02a044x', Dversion: '5.3.6', DeviceType: 'D200', HardwareVersion: 'SSD210V100' })), 10);
  const d = await openD200(t, { ...fast, drainMs: 40, serial: 'usb' });
  assert.deepEqual(cmds(t.writes), [6, 3, 0xa, 0x1a, 0xb]);
  assert.deepEqual(d.info, { model: 'D200H', serial: '02a044x', firmware: '5.3.6', hardware: 'SSD210V100' }); await d.close();
});
await check('sem resposta: fica com o número de série do USB', async () => {
  const { d } = await open({ serial: 'zza015' }); assert.deepEqual([d.info.model, d.info.serial], ['D200', 'zza015']); await d.close();
});
await check('1º commit é a página inteira; depois parcial só com o que mudou e a janela larga', async () => {
  const { t, d } = await open();
  await d.setImage(0, img(0)); await d.setImage(13, img(13, 90)); assert.equal(t.writes.length, 0);
  await d.commit();
  let s = trace(t.writes); assert.equal(s.length, 1); assert.equal(s[0]!.cmd, 1); assert.equal(s[0]!.keys.length, 14);
  const wide = s[0]!.icons['3_2'];
  t.writes.length = 0; await d.commit(); assert.equal(t.writes.length, 0, 'nada mudou');
  await d.setImage(0, img(0)); await d.commit(); assert.equal(t.writes.length, 0, 'mesma imagem');
  await d.setImage(7, img(7, 200)); await d.commit();
  s = trace(t.writes); assert.deepEqual(s.map((x) => [x.cmd, x.keys]), [[0xd, ['2_1', '3_2']]]); const base = (n: string) => n.replace(/-[0-9a-z]+(?=\.\w+$)/, '');
  assert.equal(base(s[0]!.icons['3_2']!), base(wide!)); assert.notEqual(s[0]!.icons['3_2'], wide, 'a janela larga sem mudança vai com outro nome (o D200H apaga se repetir)');
  t.writes.length = 0; await d.setImage(13, img(13, 10)); await d.commit(); assert.deepEqual(trace(t.writes)[0]!.keys, ['3_2']);
  t.writes.length = 0; await d.clear(7); await d.commit(); assert.deepEqual(trace(t.writes)[0]!.keys, ['2_1', '3_2']);
  await d.close();
});
await check('muitas teclas mudadas ou parcial desligado: página inteira', async () => {
  for (const [o, count] of [[{}, 8], [{ partial: false }, 1]] as const) {
    const { t, d } = await open(o); await d.commit(); t.writes.length = 0;
    for (let i = 0; i < count; i++) await d.setImage(i, img(i, 100 + i));
    await d.commit();
    assert.deepEqual(trace(t.writes).map((s) => [s.cmd, s.keys.length]), [[1, 14]]); await d.close();
  }
});
await check('acima do limite por ZIP: divide em inteira + parciais, janela em todos', async () => {
  const { t, d } = await open({ maxZipBytes: 120_000 });
  for (let i = 0; i < 14; i++) await d.setImage(i, noise(i));
  await d.commit();
  const s = trace(t.writes);
  assert.ok(s.length > 1); assert.equal(s[0]!.cmd, 1); assert.ok(s.slice(1).every((x) => x.cmd === 0xd));
  assert.ok(s.every((x) => x.keys.includes('3_2') && x.bytes <= 120_000));
  assert.equal(new Set(s.flatMap((x) => x.keys)).size, 14); await d.close();
});
await check('parcial desligado e página grande: baixa a qualidade e manda um 0x0001 só', async () => {
  const { t, d } = await open({ partial: false, maxZipBytes: 200_000 });
  for (let i = 0; i < 14; i++) await d.setImage(i, noise(i));
  await d.commit();
  const s = trace(t.writes); assert.deepEqual(s.map((x) => x.cmd), [1]); assert.ok(s[0]!.bytes <= 200_000); await d.close();
});
await check('fila única: keepalive e brilho não entram no meio do ZIP; commits acumulados viram um', async () => {
  const { t, d } = await open({ keepaliveMs: 10, maxImageBytes: 1_000_000, maxZipBytes: 10_000_000 }, new Slow());
  for (let i = 0; i < 5; i++) await d.setImage(i, noise(i));
  const first = d.commit();
  const all = [first, d.setBrightness(70)];
  for (let v = 0; v < 4; v++) { await d.setImage(0, img(0, 50 + v)); all.push(d.commit()); }
  await Promise.all(all); await sleep(30);
  const s = trace(t.writes), c = s.map((x) => x.cmd);
  assert.equal(c.filter((x) => x === 1).length, 1); assert.equal(c.filter((x) => x === 0xd).length, 1);
  assert.ok(c.includes(6) && c.includes(0xa)); assert.match(s.find((x) => x.cmd === 6)!.text, /^2\|0\|0\|\d\d:\d\d:\d\d\|0\|24H\|$/);
  await d.close();
});
await check('dormir: brilho 0, nada de ZIP, keepalive continua; acordar manda a página inteira', async () => {
  const { t, d } = await open({ keepaliveMs: 20 }); await d.commit(); t.writes.length = 0;
  await d.sleep(); await d.setImage(1, img(1)); await d.commit(); await d.setBrightness(30); await sleep(70);
  const s = trace(t.writes);
  assert.equal(s[0]!.text, '0'); assert.ok(s.length > 1 && s.slice(1).every((x) => x.cmd === 6));
  t.writes.length = 0; await d.wake();
  const w = trace(t.writes).filter((x) => x.cmd !== 6); assert.deepEqual(w.map((x) => x.cmd), [0xa, 1]); assert.equal(w[0]!.text, '30'); assert.equal(w[1]!.keys.length, 14);
  await d.close();
});
await check('computador dormiu (buraco no relógio): refaz o handshake e reenvia a página', async () => {
  let clock = 0;
  const { t, d } = await open({ keepaliveMs: 15, now: () => clock }); await d.commit(); t.writes.length = 0;
  clock = 3_600_000; await sleep(60);
  assert.deepEqual(cmds(t.writes).filter((_, i) => i < 6), [6, 3, 0xa, 0x1a, 0xb, 1]); await d.close();
});
await check('eventos de tecla', async () => {
  const { t, d, events } = await open();
  t.inject(encodeInputForTest({ t: 'key', i: 13, down: true })); t.inject(Buffer.alloc(1024)); t.inject(encodeInputForTest({ t: 'key', i: 13, down: false }));
  assert.deepEqual(events, [{ t: 'key', i: 13, down: true }, { t: 'key', i: 13, down: false }]); await d.close();
});
await check('janela larga (13): reenvia modo 2 (0x0006) na hora; tecla comum e aparelho dormindo não', async () => {
  const { t, d } = await open();
  t.inject(encodeInputForTest({ t: 'key', i: 0, down: true })); t.inject(encodeInputForTest({ t: 'key', i: 0, down: false }));
  await sleep(10); assert.equal(t.writes.length, 0);
  t.inject(encodeInputForTest({ t: 'key', i: 13, down: true })); await sleep(10);
  let s = trace(t.writes); assert.equal(s.length, 1); assert.equal(s[0]!.cmd, 6); assert.match(s[0]!.text, /^2\|0\|0\|\d\d:\d\d:\d\d\|0\|24H\|$/);
  t.writes.length = 0; t.inject(encodeInputForTest({ t: 'key', i: 13, down: false })); await sleep(10);
  s = trace(t.writes); assert.equal(s.length, 1); assert.equal(s[0]!.cmd, 6);
  await d.sleep(); t.writes.length = 0;
  t.inject(encodeInputForTest({ t: 'key', i: 13, down: true })); await sleep(10);
  assert.equal(t.writes.length, 0); await d.close();
});
await check('cabo puxado no meio: onClose uma vez, nada lança, nada mais é escrito', async () => {
  const { t, d } = await open({ maxImageBytes: 1_000_000 }, new Slow());
  let closed = 0; d.onClose(() => closed++);
  await d.setImage(0, noise(0)); const job = d.commit(); await sleep(5); t.fail(); await job;
  const len = t.writes.length; await d.setImage(1, img(1)); await d.commit(); await d.close();
  assert.equal(t.writes.length, len); assert.equal(closed, 1);
});
await check('erro ou trava na escrita fecha; abertura que falha rejeita', async () => {
  for (const mode of ['erro', 'trava']) {
    const { t, d } = await open({ writeTimeoutMs: 20 }); let closed = 0; d.onClose(() => closed++);
    t.write = mode === 'erro' ? async () => { throw new Error('x'); } : () => new Promise<void>(() => {});
    await d.setBrightness(10); assert.equal(closed, 1, mode); assert.ok(t.closed);
  }
  const t = new MockTransport(); t.write = async () => { throw new Error('sem permissão'); };
  await assert.rejects(openD200(t, fast), /sem permissão/); assert.ok(t.closed);
});
await check('encerramento: página preta (e o brilho de volta se dormia); repetir é inofensivo; respeita o prazo', async () => {
  const { t, d } = await open(); let closed = 0; d.onClose(() => closed++);
  await d.setImage(0, img(0)); await d.commit(); await d.sleep(); t.writes.length = 0;
  await Promise.all([d.close(), d.close()]);
  const s = trace(t.writes); assert.deepEqual(s.map((x) => x.cmd), [1, 0xa]); assert.equal(s[0]!.keys.length, 14); assert.notEqual(s[1]!.text, '0');
  assert.ok(t.closed); assert.equal(closed, 1);
  const x = await open({ closeTimeoutMs: 30 }); x.t.write = () => new Promise<void>(() => {});
  const t0 = Date.now(); await x.d.close(); assert.ok(Date.now() - t0 < 500); assert.ok(x.t.closed);
});
await check('encerramento no escuro: brilho 0 e nada o devolve', async () => {
  for (const asleep of [false, true]) {
    const { t, d } = await open(); await d.commit(); if (asleep) await d.sleep(); t.writes.length = 0;
    await d.close({ dark: true });
    const s = trace(t.writes); assert.deepEqual(s.map((x) => x.cmd), [0xa, 1]); assert.equal(s[0]!.text, '0');
  }
});
await check('aberto apagado: brilho 0, nenhum ZIP até acordar; buraco no relógio mantém apagado', async () => {
  let clock = 0;
  const t = new MockTransport(), d = await openD200(t, { ...fast, asleep: true, keepaliveMs: 15, now: () => clock, brightness: 60 });
  await d.setImage(0, img(0)); await d.commit(); clock = 3_600_000; await sleep(60);
  const s = trace(t.writes);
  assert.ok(s.filter((x) => x.cmd === 0xa).length >= 2 && s.filter((x) => x.cmd === 0xa).every((x) => x.text === '0')); assert.ok(!s.some((x) => x.cmd === 1));
  t.writes.length = 0; await d.wake();
  const w = trace(t.writes).filter((x) => x.cmd !== 6); assert.deepEqual(w.map((x) => x.cmd), [0xa, 1]); assert.equal(w[0]!.text, '60'); await d.close();
});
await check('VirtualD200', async () => {
  const d = new VirtualD200(), got: D200Event[] = []; d.on((e) => got.push(e));
  await d.setImage(13, img(13)); await d.commit(); await d.setBrightness(40); d.emit({ t: 'key', i: 1, down: true });
  assert.deepEqual([d.images.has(13), d.commits, d.brightness, got.length], [true, 1, 40, 1]); await d.close();
});

// ---------- backend HID ----------
const base = { vendorId: 0x2207, productId: 0x0019, interface: 0, serialNumber: 'S1' };
const control = { ...base, path: 'c', usagePage: 0x0c, usage: 1 };
const keyboard = { ...base, path: 'k', interface: 1, usagePage: 1, usage: 6 };
await check('findD200: só a interface de controle, nunca a do teclado', () => {
  const list = [keyboard, control, { ...control, path: 'i', interface: 1 }, { ...control, path: 'k' }, { ...control, path: 'o', vendorId: 1 }, { ...control, path: 'p', productId: 2 }];
  assert.deepEqual(findD200(list).map((d) => d.path), ['c']);
});
const fakeHid = () => {
  const log: string[] = [], on: Record<string, (x: any) => void> = {};
  const hid: HidModule = {
    devicesAsync: async () => [keyboard, control],
    HIDAsync: { open: async (p) => { log.push(`open ${p}`); return { on: (ev: string, f: (x: any) => void) => { on[ev] = f; }, write: async () => 1025, close: async () => { log.push('close'); } }; } },
  };
  return { hid, log, on };
};
await check('backend: recusa com o Ulanzi Studio aberto, nunca abre o teclado, solta se ele abrir depois', async () => {
  const f = fakeHid();
  await assert.rejects((await loadHidBackend({ hid: f.hid, appRunning: async () => true }))!.open('c'), (e: any) => e instanceof BusyError && e.code === 'EBUSY');
  let running = false;
  const b = (await loadHidBackend({ hid: f.hid, appRunning: async () => running, watchMs: 5 }))!;
  await assert.rejects(b.open('k')); assert.deepEqual(f.log, []);
  const t = await b.open('c'); let err: any = null; t.onClose((e) => { err = e; });
  running = true; await sleep(30);
  assert.equal(err?.code, 'EBUSY'); await assert.rejects(t.write(Buffer.alloc(1025))); assert.deepEqual(f.log, ['open c', 'close']);
});
await check('officialAppRunning por sistema', async () => {
  const run = (ok: boolean, out = '') => async () => ({ ok, out });
  assert.equal(await officialAppRunning('darwin', run(true)), true);
  assert.equal(await officialAppRunning('linux', run(false)), false);
  assert.equal(await officialAppRunning('win32', run(true, '"Ulanzi Studio.exe","10"')), true);
  assert.equal(await officialAppRunning('win32', run(true, '"UlanziDeck.exe","10"')), true);
  assert.equal(await officialAppRunning('win32', run(true, '"node.exe","10"')), false);
});
await check('sem permissão de HID (instância de teste) não carrega o node-hid', async () => {
  if (process.env.DECK_NOHID || process.env.DECK_DRYRUN) assert.equal(await loadHidBackend(), null);
});

await check('nome de imagem nunca repete: ZIPs do mesmo envio, outra sessão; igual no mesmo ZIP é um arquivo só', async () => {
  const names = (s: Sent[]) => s.flatMap((z) => [...new Set(Object.values(z.icons))]);
  const run = async () => {
    const { t, d } = await open({ maxZipBytes: 60_000 });
    for (let k = 0; k < 13; k++) await d.setImage(k, noise(k)); await d.setImage(13, noise(13)); await d.commit();
    const s = trace(t.writes); await d.close(); return s;
  };
  const a = await run(), b = await run();
  assert.ok(a.length > 2, `a página foi dividida (${a.length} ZIPs)`);
  const all = [...names(a), ...names(b)]; assert.equal(new Set(all).size, all.length, 'nome repetido entre ZIPs ou sessões');
  const { t, d } = await open(); await d.commit();
  const z = trace(t.writes)[0]!; assert.equal(new Set(Object.values(z.icons)).size, 2, 'teclas pretas iguais dividem o arquivo (mais a janela larga)'); await d.close();
});

console.log(`${n} verificações, ${fail} falha(s)`);
process.exit(fail ? 1 : 0);
