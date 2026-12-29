// Testes do N4: driver e backend HID, só com transportes falsos (nada toca no USB).
import assert from 'node:assert/strict';
import { openN4 } from '../src/n4/driver.ts';
import { BusyError, findN4, loadHidBackend, officialAppRunning } from '../src/n4/hid.ts';
import type { HidModule } from '../src/n4/hid.ts';
import { encodeInputForTest, MockTransport } from '../src/n4/mock.ts';
import { assertAllowed } from '../src/n4/protocol.ts';
import type { DeviceEvent, Rgba, Surface } from '../src/n4/types.ts';

let n = 0, fail = 0;
const check = async (name: string, f: () => unknown) => { n++; try { await f(); } catch (e) { fail++; console.error(`FALHOU ${name}:`, (e as Error).stack); } };
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const img = (s: Surface, v = 40): Rgba => { const w = s.kind === 'key' ? 112 : 176; return { w, h: 112, data: new Uint8ClampedArray(w * 112 * 4).fill(v) }; };
const K = (i: number): Surface => ({ kind: 'key', i });

/** Transporte lento, para as filas terem o que ordenar. */
class Slow extends MockTransport {
  delay = 1;
  override async write(r: Buffer): Promise<void> { await sleep(this.delay); await super.write(r); }
}
/** Relatórios -> nomes ("BAT:11", "DATA"...). Falha se um comando cair no meio dos blocos de uma imagem ou fugir da lista branca. */
function trace(writes: Buffer[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < writes.length; i++) {
    const r = writes[i]!;
    assertAllowed(r);
    const s = r.toString('latin1', 6, 16);
    const name = ['CONNECT', 'LBLIG', 'SETLB', 'DIS', 'LIG', 'BAT', 'STP', 'CLE', 'HAN'].find((x) => s.startsWith(x))!;
    if (name === 'BAT') {
      const size = r.readUInt32BE(9), chunks = Math.ceil(size / 1024), data = Buffer.concat(writes.slice(i + 1, i + 1 + chunks).map((c) => c.subarray(1)));
      assert.ok(data[0] === 0xff && data[1] === 0xd8 && data[size - 2] === 0xff && data[size - 1] === 0xd9, 'imagem intercalada');
      out.push(`BAT:${r[13]}`); i += chunks;
    } else if (name === 'CLE') out.push(r[11] === 0x44 ? 'CLE:DC' : `CLE:${r[12]}`);
    else if (name === 'LIG' || name === 'LBLIG') out.push(`${name}:${r[11]}`);
    else out.push(name);
  }
  return out;
}
const open = async (o: Parameters<typeof openN4>[1] = {}, t: MockTransport = new MockTransport()) => {
  const d = await openN4(t, { keepaliveMs: 1_000_000, ...o });
  const events: DeviceEvent[] = []; d.on((e) => events.push(e));
  t.writes.length = 0;
  return { t, d, events };
};

await check('abertura: DIS, LIG, CLE FF, STP', async () => {
  const t = new MockTransport(); const d = await openN4(t, { serial: 'abc' });
  assert.deepEqual(trace(t.writes), ['DIS', 'LIG:50', 'CLE:255', 'STP']); assert.equal(d.info.serial, 'abc'); await d.close();
});
await check('fila única: imagens, LEDs e keepalive nunca se misturam', async () => {
  const { t, d } = await open({ keepaliveMs: 100 }, new Slow());   // não baixar: o timer do Windows (~16 ms) viraria "o computador dormiu" (buraco > 2,5x o intervalo)
  await Promise.all([d.setImage(K(0), img(K(0))), d.setLeds([1, 2, 3, 4], 60), d.setImage(K(5), img(K(5))), d.setBrightness(70), d.commit()]);
  await sleep(350);
  const tr = trace(t.writes);
  for (const x of ['BAT:11', 'BAT:6', 'SETLB', 'STP', 'CONNECT']) assert.ok(tr.includes(x), x);
  assert.ok(tr.indexOf('STP') > tr.indexOf('BAT:6'), 'commit depois das imagens');
  await d.close();
});
await check('só a última imagem de cada superfície é enviada, e o commit fica por último', async () => {
  const { t, d } = await open({}, new Slow());
  const all = [d.setImage(K(1), img(K(1))), d.setImage(K(0), img(K(0), 10)), d.commit()];
  for (let v = 20; v < 120; v += 20) all.push(d.setImage(K(0), img(K(0), v)));
  all.push(d.setImage(K(2), img(K(2))), d.commit());
  await Promise.all(all);
  assert.deepEqual(trace(t.writes), ['BAT:12', 'BAT:11', 'BAT:13', 'STP']); await d.close();
});
await check('clear descarta o que estava na fila', async () => {
  const { t, d } = await open({}, new Slow());
  await Promise.all([d.setImage(K(0), img(K(0))), d.setImage(K(1), img(K(1))), d.clear(K(1))]);
  assert.deepEqual(trace(t.writes), ['BAT:11', 'CLE:12', 'STP']);
  t.writes.length = 0; await d.clear(); assert.deepEqual(trace(t.writes), ['CLE:255', 'STP']); await d.close();
});
await check('LEDs: tudo apagado só zera o brilho (senão o firmware liga o arco-íris)', async () => {
  const { t, d } = await open();
  await d.setLeds([null, 0, null, null], 80); assert.deepEqual(trace(t.writes), ['LBLIG:0']);
  t.writes.length = 0; await d.setLeds([0xff0000, null, null, null], 0); assert.deepEqual(trace(t.writes), ['LBLIG:0']);
  t.writes.length = 0; await d.setLeds([0xff0000, null, null, null], 40); assert.deepEqual(trace(t.writes), ['SETLB', 'LBLIG:40']); await d.close();
});
await check('keepalive: só CONNECT, como o app oficial', async () => {
  const { t, d } = await open({ keepaliveMs: 100 }); await sleep(250);
  const tr = trace(t.writes);
  assert.ok(tr.length && tr.every((x) => x === 'CONNECT'), tr.join()); await d.close();
});
await check('dormir guarda tudo, mantém CONNECT e acordar reenvia', async () => {
  const { t, d } = await open({ keepaliveMs: 100 });
  await d.setImage(K(0), img(K(0))); await d.setLeds([5, 5, 5, 5], 50); t.writes.length = 0;
  await d.sleep(); await d.setImage(K(1), img(K(1))); await d.commit(); await d.setBrightness(30); await sleep(250);
  const tr = trace(t.writes);
  assert.deepEqual(tr.slice(0, 4), ['LBLIG:0', 'LIG:0', 'CLE:255', 'STP']); assert.ok(tr.length > 4 && tr.slice(4).every((x) => x === 'CONNECT'), tr.join()); assert.ok(!tr.includes('HAN'));
  t.writes.length = 0; await d.wake();
  assert.deepEqual(trace(t.writes).slice(0, 7), ['DIS', 'LIG:30', 'BAT:11', 'BAT:12', 'STP', 'SETLB', 'LBLIG:50']);
  await d.close();
});
await check('suspensão do computador (buraco no relógio): reenvia a tela', async () => {
  let clock = 0;
  const { t, d } = await open({ keepaliveMs: 15, now: () => clock });
  await d.setImage(K(0), img(K(0))); t.writes.length = 0;
  clock = 3_600_000; await sleep(25);
  assert.ok(trace(t.writes).includes('BAT:11')); await d.close();
});
await check('entradas viram eventos', async () => {
  const { t, d, events } = await open();
  t.inject(encodeInputForTest({ t: 'key', i: 3, down: true })); t.inject(Buffer.alloc(512)); t.inject(encodeInputForTest({ t: 'dialTurn', i: 1, delta: 1 }));
  assert.deepEqual(events, [{ t: 'key', i: 3, down: true }, { t: 'dialTurn', i: 1, delta: 1 }]); await d.close();
});
const down: DeviceEvent = { t: 'dialPress', i: 0, down: true }, up: DeviceEvent = { t: 'dialPress', i: 0, down: false };
await check('knob com "soltar": segurar funciona depois do primeiro', async () => {
  const { t, d, events } = await open({ releaseMs: 20 });
  t.inject(encodeInputForTest(down)); t.inject(encodeInputForTest(up));
  t.inject(encodeInputForTest(down)); await sleep(40); assert.deepEqual(events, [down, up, { ...down, release: true }]);
  t.inject(encodeInputForTest(up)); assert.deepEqual(events, [down, up, { ...down, release: true }, up]); await d.close();
});
await check('knob sem "soltar": o driver gera; soltar atrasado não duplica', async () => {
  const { t, d, events } = await open({ releaseMs: 20 });
  const auto = { ...up, synthetic: true };
  t.inject(encodeInputForTest(down)); await sleep(40); assert.deepEqual(events, [down, auto]);
  t.inject(encodeInputForTest(down)); await sleep(40); assert.deepEqual(events, [down, auto, down, auto]);
  t.inject(encodeInputForTest(up)); assert.equal(events.length, 4); await d.close();
});
await check('cabo puxado no meio: onClose uma vez, nada lança, nada mais é escrito', async () => {
  const { t, d } = await open({ keepaliveMs: 5 }, new Slow());
  let closed = 0; d.onClose(() => closed++);
  const jobs = [d.setImage(K(0), img(K(0))), d.setImage(K(1), img(K(1))), d.commit()];
  await sleep(2); (t as MockTransport).fail(); await Promise.all(jobs);
  const len = t.writes.length; await d.setImage(K(2), img(K(2))); await sleep(15); await d.close();
  assert.equal(t.writes.length, len); assert.equal(closed, 1);
});
await check('erro de escrita fecha o aparelho; escrita travada também', async () => {
  for (const mode of ['erro', 'trava']) {
    const { t, d } = await open({ writeTimeoutMs: 20 });
    let closed = 0; d.onClose(() => closed++);
    t.write = mode === 'erro' ? async () => { throw new Error('x'); } : () => new Promise<void>(() => {});
    await d.setBrightness(10); assert.equal(closed, 1, mode); assert.ok(t.closed);
  }
});
await check('abertura que falha rejeita', async () => {
  const t = new MockTransport(); t.write = async () => { throw new Error('sem permissão'); };
  await assert.rejects(openN4(t), /sem permissão/); assert.ok(t.closed);
});
await check('encerramento: apaga LEDs, CLE DC, fecha; descarta a fila; repetir é inofensivo', async () => {
  const { t, d } = await open({}, new Slow());
  let closed = 0; d.onClose(() => closed++);
  void d.setImage(K(0), img(K(0))); void d.setImage(K(1), img(K(1)));
  await Promise.all([d.close(), d.close()]);
  assert.deepEqual(trace(t.writes), ['BAT:11', 'LBLIG:0', 'CLE:DC', 'HAN']); assert.ok(t.closed); assert.equal(closed, 1);
});
await check('encerramento não passa do prazo com o aparelho travado', async () => {
  const { t, d } = await open({ closeTimeoutMs: 30 }); t.write = () => new Promise<void>(() => {});
  const t0 = Date.now(); await d.close(); assert.ok(Date.now() - t0 < 500); assert.ok(t.closed);
});

await check('knob sem "soltar": girar apertado adia o soltar gerado', async () => {
  const { t, d, events } = await open({ releaseMs: 60 });
  t.inject(encodeInputForTest(down));
  for (let k = 0; k < 4; k++) { await sleep(25); t.inject(encodeInputForTest({ t: 'dialTurn', i: 0, delta: 1 })); }
  assert.ok(!events.some((e) => e.t === 'dialPress' && !e.down), 'soltou no meio do giro'); await sleep(100);
  assert.equal(events.filter((e) => e.t === 'dialPress' && !e.down).length, 1); await d.close();
});

// ---------- backend HID ----------
const vendor = { path: 'v', vendorId: 0x5548, productId: 0x1021, usagePage: 0xffa0, usage: 1, serialNumber: 'S1' };
const keyboard = { path: 'k', vendorId: 0x5548, productId: 0x1021, usagePage: 1, usage: 6 };
await check('findN4: só a interface proprietária', () => {
  assert.deepEqual(findN4([keyboard, vendor, { ...vendor, path: 'o', vendorId: 1 }, { ...vendor, path: 'p', productId: 2 }]).map((d) => d.path), ['v']);
});
const fakeHid = () => {
  const log: string[] = [], on: Record<string, (x: any) => void> = {};
  const hid: HidModule = {
    devicesAsync: async () => [keyboard, vendor],
    HIDAsync: { open: async (path, o) => { log.push(`open ${path} ${o?.nonExclusive}`); return { on: (ev: string, f: (x: any) => void) => { on[ev] = f; }, write: async () => { log.push('write'); return 1025; }, close: async () => { log.push('close'); } }; } },
  };
  return { hid, log, on };
};
await check('backend: recusa com o app oficial aberto e nunca abre o teclado', async () => {
  const f = fakeHid();
  const busy = await loadHidBackend({ hid: f.hid, appRunning: async () => true });
  await assert.rejects(busy!.open('v'), (e: any) => e instanceof BusyError && e.code === 'EBUSY');
  const b = await loadHidBackend({ hid: f.hid, appRunning: async () => false });
  await assert.rejects(b!.open('k'));
  assert.deepEqual(f.log, []);
  assert.equal((await b!.list())[1]!.serial, 'S1');
});
await check('backend: app aberto depois solta o aparelho; erro de leitura fecha', async () => {
  let running = false;
  const f = fakeHid(), b = await loadHidBackend({ hid: f.hid, appRunning: async () => running, watchMs: 5 });
  const t = await b!.open('v'); let err: any = null; t.onClose((e) => { err = e; });
  running = true; await sleep(25);
  assert.equal(err?.code, 'EBUSY'); await assert.rejects(t.write(Buffer.alloc(1025)));
  assert.deepEqual(f.log, ['open v false', 'close']);
  running = false; const t2 = await b!.open('v'); let n2 = 0; t2.onClose(() => n2++);
  f.on.error!(new Error('unplug')); await t2.close(); assert.equal(n2, 1);
});
await check('officialAppRunning por sistema', async () => {
  const run = (ok: boolean, out = '') => async () => ({ ok, out });
  assert.equal(await officialAppRunning('darwin', run(true)), true);
  assert.equal(await officialAppRunning('linux', run(false)), false);
  assert.equal(await officialAppRunning('win32', run(true, '"StreamDock.exe","10"')), true);
  assert.equal(await officialAppRunning('win32', run(true, '"node.exe","10"')), false);
});
await check('sem permissão de HID (instância de teste) não carrega o node-hid', async () => {
  if (process.env.DECK_NOHID || process.env.DECK_DRYRUN) assert.equal(await loadHidBackend(), null);
});

await check('fundo do aparelho: só a tela inteira volátil, reenviado ao acordar e tirado ao fechar', async () => {
  const P = await import('../src/n4/protocol.ts'), jpeg = await P.encodeBackground(null);
  const { header } = P.backgroundReports(jpeg);
  P.assertAllowed(header); P.assertAllowed(P.clearBackground());
  const other = Buffer.from(header); other.writeUInt16BE(150, 21); assert.throws(() => P.assertAllowed(other));
  const layer = Buffer.from(header); layer[24] = 1; assert.throws(() => P.assertAllowed(layer));
  const t = new MockTransport(), d = await openN4(t, { keepaliveMs: 1_000_000 });
  const names = () => t.writes.map((w) => w.toString('latin1', 6, 11)).filter((x) => /^(BGPIC|BGCLE)/.test(x) || x.startsWith('HAN'));
  await d.setBackground(jpeg); await d.sleep(); await d.wake();
  assert.deepEqual(names(), ['BGPIC', 'BGPIC']);
  await d.close();
  assert.deepEqual(names(), ['BGPIC', 'BGPIC', 'BGPIC', 'BGCLE', 'HAN\0\0']);
});
await check('ícone com transparência vai em PNG; sem ela, JPEG', async () => {
  const P = await import('../src/n4/protocol.ts');
  const data = new Uint8ClampedArray(112 * 112 * 4);
  assert.equal(P.encodeImage({ kind: 'key', i: 0 }, { w: 112, h: 112, data, alpha: true }).toString('latin1', 1, 4), 'PNG');
  assert.equal(P.encodeImage({ kind: 'key', i: 0 }, { w: 112, h: 112, data })[0], 0xff);
});

console.log(`${n} verificações, ${fail} falha(s)`);
process.exit(fail ? 1 : 0);
