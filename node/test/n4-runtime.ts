// Testes do N4: runtime, desenho das telas e manager, com o aparelho virtual / transporte falso e relógio falso. Nada toca no USB nem no sistema (DRYRUN).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-n4rt-'));
Object.assign(process.env, { DECK_DATA: dir, DECK_DRYRUN: '1', DECK_NOHID: '1', DECK_NOMDNS: '1', DECK_NORES: '1', DECK_NOPLUGINS: '1' });
const { Store } = await import('../src/config.ts');
const { Profiles } = await import('../src/profiles.ts');
const { Workspaces } = await import('../src/workspaces.ts');
const { AutoSwitch } = await import('../src/focus.ts');
const { Runtime } = await import('../src/n4/runtime.ts');
const { createN4Manager } = await import('../src/n4/manager.ts');
const { VirtualDevice, MockTransport, encodeInputForTest } = await import('../src/n4/mock.ts');
const { openN4 } = await import('../src/n4/driver.ts');
const { BusyError } = await import('../src/n4/hid.ts');
const { renderSurface, renderSurfacePreview } = await import('../src/n4/surface.ts');
const { CTL, keySlot } = await import('../src/layout.ts');
const { UPLOADS } = await import('../src/env.ts');
import type { Button, Action } from '../src/config.ts';
import type { DialEvent, PluginApi, Timers, HidBackend } from '../src/n4/types.ts';

let total = 0, fails = 0;
const ok = (cond: unknown, msg: string) => { total++; if (!cond) { fails++; console.error(`FALHOU: ${msg}`); if (process.env.T_DEBUG) console.error(logs.splice(0).slice(-8).join('\n'), (globalThis as any).dbg?.()); } };
const logs: string[] = [];
const realLog = console.log;
console.log = (...a: unknown[]) => { logs.push(a.join(' ')); };
const logged = (re: RegExp) => logs.filter((l) => re.test(l)).length;

class Clock {
  t = 1_000_000;
  private seq = 0;
  private list = new Map<number, { at: number; fn: () => void; every?: number }>();
  now = () => this.t;
  private add(fn: () => void, ms: number, every?: number) { const id = ++this.seq; this.list.set(id, { at: this.t + ms, fn, ...(every ? { every } : {}) }); return id as any; }
  timers: Timers = {
    setTimeout: ((fn: () => void, ms = 0) => this.add(fn, ms)) as any, clearTimeout: ((id: number) => { this.list.delete(id); }) as any,
    setInterval: ((fn: () => void, ms = 0) => this.add(fn, ms, ms)) as any, clearInterval: ((id: number) => { this.list.delete(id); }) as any,
  };
  async advance(ms: number, rt: { flushIdle(): Promise<void> }) {
    const end = this.t + ms;
    for (;;) {
      const next = [...this.list].filter(([, v]) => v.at <= end).sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
      if (!next) break;
      const [id, v] = next; this.t = v.at;
      if (v.every) v.at += v.every; else this.list.delete(id);
      v.fn(); await rt.flushIdle();
    }
    this.t = end;
  }
}

const esp = new Store(path.join(dir, 'config.json'), path.join(dir, 'settings.json'));
const workspaces = new Workspaces({ store: esp, profiles: new Profiles(esp, dir) }, { dir });
const ws = workspaces.ensureN4(), store = ws.store;

const calls: string[] = [];
let answer: [boolean, string] = [true, 'ok'];
const host: PluginApi = {
  async pluginPress(pid, slot) { calls.push(`press ${slot}`); return answer; },
  pluginKey(_pid, slot, down, cancel) { calls.push(`key ${slot} ${down ? 'down' : cancel ? 'cancel' : 'up'}`); },
  async pluginDial(_pid, slot, ev: DialEvent) { calls.push(`dial ${slot} ${ev.t}${ev.t === 'rotate' ? ` ${ev.ticks} ${ev.held}` : ''}${ev.t === 'up' && ev.cancel ? ' cancel' : ''}`); return [true, 'ok']; },
};
const clock = new Clock(), dev = new VirtualDevice();
const rt = new Runtime(ws, dev, { host, now: clock.now, timers: clock.timers });
/** Espera o trabalho em andamento sem disparar temporizadores. */
const idle = async () => { for (let k = 0; k < 200; k++) { const r = rt as any; if (!r.pending.size && !r.job) return; await Promise.allSettled([...r.pending, r.job]); } };
const c = { flushIdle: idle };
const go = (ms: number) => clock.advance(ms, c);
const emit = async (e: Parameters<typeof dev.emit>[0]) => { dev.emit(e); await idle(); };
const tapKey = async (i: number, ms = 50) => { await emit({ t: 'key', i, down: true }); await go(ms); await emit({ t: 'key', i, down: false }); };

const home = store.cfg.current;
const page = (id: number) => store.getPage(id)!;
const set = (pid: number, slot: number, patch: Partial<Button>) => { Object.assign(page(pid).buttons[slot]!, patch); store.bumpSlot(pid, slot); store.cfg.rev++; };
const addPage = (name: string, extra: object = {}) => {
  const id = store.cfg.next_id++;
  store.cfg.pages.push({ id, name, buttons: Array.from({ length: store.pageLen }, () => ({ label: '', action: null, color: null, image: null, imgrev: 1 })), ...extra });
  store.cfg.rev++; return id;
};
const second = addPage('Dois');
store.getPage(second)!.buttons[CTL.dial + 3]!.action = { type: 'rotate', left: null, right: null, mode: 'pages' };
const url = (u: string): Action => ({ type: 'url', url: u });

// ---------- primeira pintura ----------
(globalThis as any).dbg = () => { const r = rt as any; return { cur: store.cfg.current, asleep: r.asleep, job: !!r.job, pend: r.pending.size, dirty: r.dirty, last: r.lastInput, t: clock.t, rs: r.releaseSeen, turning: [...r.turning], q: [...r.turns] }; };
rt.start(); await idle();
ok(dev.images.size === 14, `14 telas pintadas (${dev.images.size})`);
ok(dev.images.get('key0')?.w === 112 && dev.images.get('key0')?.h === 112, 'tecla 112x112');
ok(dev.images.get('zone3')?.w === 176 && dev.images.get('zone3')?.h === 112, 'trecho 176x112');
ok(dev.commits === 1, `um commit por lote (${dev.commits})`);
ok(dev.brightness === 80 && dev.ledBrightness === 60, 'brilho e LEDs dos ajustes');
ok(dev.leds[0] !== null && dev.leds[2] === null, 'LED aceso só onde há knob configurado');
ok((await renderSurface(store, home, CTL.dial)).width === 176, 'knob desenhado 176x112');
ok((await renderSurfacePreview(store, home, CTL.zone)).readUInt32BE(16) === 352, 'prévia em 2x');
ok((await renderSurfacePreview(store, home, keySlot(0))).readUInt32BE(16) === 224, 'prévia da tecla em 2x');

// ---------- só o que mudou ----------
let n = dev.sent.length; await go(500);
ok(dev.sent.length === n, 'nada é reenviado sem mudança');
set(home, keySlot(0), { label: 'Site', action: url('https://um.example'), color: '#ff0000' }); await go(100);
ok(dev.sent.slice(n).join() === 'key0', `só a tecla mudada (${dev.sent.slice(n)})`);
set(home, CTL.dial, { color: '#00ff00' }); await go(100);
ok(dev.leds[0] === 0x00ff00, 'cor do LED vem do knob');

// ---------- teclas ----------
n = logged(/um\.example/);
await emit({ t: 'key', i: 0, down: true }); await go(30); ok(logged(/um\.example/) === n + 1, 'tecla sem ação de segurar age já no aperto');
await emit({ t: 'key', i: 0, down: false }); ok(logged(/um\.example/) === n + 1, 'soltar não repete a ação');
let sent = dev.sent.length; await go(100);
ok(!(rt as any).toasts.has('key0'), 'sucesso não mostra mensagem na tecla');
sent = dev.sent.length; await go(1700);
ok(!(rt as any).toasts.size, 'continua sem mensagem');
set(home, keySlot(1), { action: url('https://curto.example'), alt: url('https://longo.example') });
await emit({ t: 'key', i: 1, down: true }); await go(700);
ok(logged(/longo\.example/) === 1, 'segurar dispara enquanto segura');
await emit({ t: 'key', i: 1, down: false }); ok(logged(/curto\.example/) === 0, 'soltar depois de segurar não age');
await tapKey(1); ok(logged(/curto\.example/) === 1, 'toque curto faz a ação normal');
set(home, keySlot(2), { action: { type: 'plugin', plugin: 'x', actionid: 'a' } });
calls.length = 0; await tapKey(2);
ok(calls.join() === `key ${keySlot(2)} down,key ${keySlot(2)} up,press ${keySlot(2)}`, `plugin recebe apertar, soltar e o aviso é buscado (${calls})`);
ok(!(rt as any).toasts.has('key2'), '"ok" do plugin não cobre o ícone');
await tapKey(7); ok(calls.length === 3, 'tecla vazia não faz nada');
answer = [true, 'Luz ligada']; await tapKey(2);
ok((rt as any).toasts.get('key2')?.err === false, 'toast do plugin aparece na tecla, sem ser erro');
await go(2000); ok(!(rt as any).toasts.size, 'e some sozinho');
const { postNotice, noticeOf } = await import('../src/notices.ts');
let painted = dev.sent.length; postNotice(home, keySlot(2), 'Sem resposta', true); await go(200);
ok(dev.sent.slice(painted).includes('key2'), 'aviso fora de um toque redesenha a tecla');
painted = dev.sent.length; postNotice(home, CTL.dial + 1, '22°C', false); await go(200);
ok(dev.sent.slice(painted).includes('zone1'), 'aviso de knob aparece no trecho da faixa');
const realNow = Date.now; Date.now = () => realNow() + 5000;
painted = dev.sent.length; await go(200);
ok(!noticeOf(home, keySlot(2)) && dev.sent.slice(painted).includes('key2'), 'o aviso some e a tecla volta ao normal');
Date.now = realNow;
answer = [false, 'plugin iniciando, tente de novo']; await tapKey(2);
ok((rt as any).toasts.get('key2')?.err === true, 'erro do plugin aparece na tecla');
answer = [true, 'ok']; await go(2000);

// ---------- pastas ----------
const folder = addPage('Pasta', { parent: home, autoBack: true });
set(folder, keySlot(0), { action: url('https://pasta.example') });
set(home, keySlot(3), { action: { type: 'folder', page: folder } });
await tapKey(3); ok(store.cfg.current === folder, 'abre a subpasta');
await go(100); await tapKey(0);
ok(store.cfg.current === home && logged(/pasta\.example/) === 1, 'volta sozinho depois da ação');

// ---------- faixa de toque ----------
calls.length = 0;
set(home, CTL.dialPress + 2, { action: url('https://aperto3.example') });
await emit({ t: 'zoneTap', i: 2 }); ok(logged(/aperto3/) === 1, 'trecho vazio = aperto do knob');
set(home, CTL.zone + 2, { label: 'Zona', action: url('https://zona3.example') }); await go(100);
await emit({ t: 'zoneTap', i: 2 }); ok(logged(/zona3/) === 1 && logged(/aperto3/) === 1, 'trecho preenchido vale como botão');
sent = dev.sent.length;
await emit({ t: 'swipe', dir: 'left' }); ok(store.cfg.current === second, 'deslizar para a esquerda = próxima página');
await go(100); ok(dev.sent.length > sent && dev.sent.slice(sent).includes('zone2'), 'página nova redesenha');
await emit({ t: 'swipe', dir: 'right' }); ok(store.cfg.current === home, 'deslizar para a direita = anterior');
set(home, CTL.swipe, { action: url('https://deslize.example') });
await emit({ t: 'swipe', dir: 'left' }); ok(logged(/deslize/) === 1 && store.cfg.current === home, 'deslizar com ação própria');

// ---------- knobs: girar ----------
set(home, CTL.dial + 2, { label: 'Zoom', action: { type: 'rotate', left: url('https://esq.example'), right: url('https://dir.example') } });
dev.emit({ t: 'dialTurn', i: 2, delta: 1 }); dev.emit({ t: 'dialTurn', i: 2, delta: 1 }); dev.emit({ t: 'dialTurn', i: 2, delta: 1 });
await idle(); ok(logged(/dir\.example/) === 0, 'passos são juntados antes de agir');
await go(40); ok(logged(/dir\.example/) === 3, `um passo por detente (${logged(/dir\.example/)})`);
await emit({ t: 'dialTurn', i: 2, delta: -1 }); await go(40); ok(logged(/esq\.example/) === 1, 'sentido anti-horário');
await emit({ t: 'dialTurn', i: 1, delta: -1 }); await go(40);
ok(ws.display!.get().brightness === 75 && dev.brightness === 75, `knob 2 muda o brilho do aparelho (${dev.brightness})`);
ok(logged(/não implementado/) === 0, 'turn implementado');
await emit({ t: 'dialTurn', i: 3, delta: 1 }); await go(40); ok(store.cfg.current === second, 'knob 4 troca de página');
await emit({ t: 'dialTurn', i: 3, delta: -1 }); await go(40); await go(2000);
set(home, CTL.dial + 2, { action: { type: 'plugin', plugin: 'x', actionid: 'd' } });
calls.length = 0; await emit({ t: 'dialTurn', i: 2, delta: 2 }); await go(40);
ok(calls.join() === `dial ${CTL.dial + 2} rotate 2 false`, `knob de plugin recebe o giro (${calls})`);

// ---------- knobs: apertar, sem "soltar" ----------
calls.length = 0; set(home, CTL.dialPress + 2, { action: null });
await emit({ t: 'dialPress', i: 2, down: true }); await go(400);
ok(calls.join() === `dial ${CTL.dial + 2} down,dial ${CTL.dial + 2} up`, `plugin recebe soltar mesmo sem o aparelho mandar (${calls})`);
n = logged(/aperto1/);
set(home, CTL.dialPress, { action: url('https://aperto1.example') });
await emit({ t: 'dialPress', i: 0, down: true }); ok(logged(/aperto1/) === n + 1, 'aperto simples age na hora');
await go(700);
set(home, CTL.dialPress, { action: url('https://aperto1.example'), alt: url('https://segura1.example') });
await emit({ t: 'dialPress', i: 0, down: true }); await go(700);
ok(logged(/aperto1/) === n + 2 && logged(/segura1/) === 0, 'sem soltar conhecido, segurar vale como toque');

// ---------- knobs: com "soltar" ----------
await emit({ t: 'dialPress', i: 0, down: true }); await go(80); await emit({ t: 'dialPress', i: 0, down: false });
ok(logged(/aperto1/) === n + 3, 'toque curto age ao soltar');
await emit({ t: 'dialPress', i: 0, down: true }); await go(700);
ok(logged(/segura1/) === 1, 'segurar o knob dispara a ação de segurar');
await emit({ t: 'dialPress', i: 0, down: false }); ok(logged(/aperto1/) === n + 3, 'e soltar não repete');
set(home, CTL.dial, { action: { type: 'rotate', left: null, right: null, holdRight: url('https://apertado.example') } });
await emit({ t: 'dialPress', i: 0, down: true }); await emit({ t: 'dialTurn', i: 0, delta: 1 }); await go(40);
await emit({ t: 'dialPress', i: 0, down: false }); await go(700);
ok(logged(/apertado/) === 1 && logged(/aperto1/) === n + 3 && logged(/segura1/) === 1, 'girar apertado não dispara o aperto');

// ---------- repouso ----------
await go(10 * 60_000 + 200);
ok(dev.asleep && dev.leds.every((x) => x === null), 'dorme depois de sleepMin e apaga os LEDs');
n = logged(/um\.example/); sent = dev.sent.length;
await tapKey(0); ok(!dev.asleep && logged(/um\.example/) === n, 'o primeiro toque só acorda');
await go(100); ok(dev.leds[0] !== null && dev.sent.length === sent, 'LEDs voltam; imagens iguais não são redesenhadas');
await tapKey(0); ok(logged(/um\.example/) === n + 1, 'o segundo toque age');
await go(10 * 60_000 + 200);
await emit({ t: 'touch', x: 100, y: 50 }); await emit({ t: 'swipe', dir: 'left' }); await emit({ t: 'zoneTap', i: 2 });
ok(!dev.asleep && store.cfg.current === home && logged(/zona3/) === 1, 'o gesto que acorda é engolido inteiro');
await go(1000); ws.display!.set({ sleepMin: 0 }); await go(30 * 60_000);
ok(!dev.asleep, 'sleepMin 0 nunca dorme');
ws.display!.set({ led: 10, brightness: 40 }); await go(100);
ok(dev.ledBrightness === 10 && dev.brightness === 40, 'ajustes aplicados na hora');

// ---------- troca automática pelo app em foco ----------
page(second).apps = [{ name: 'Editor', bundle: 'com.example.editor' }];
const focus = new AutoSwitch(store);
focus.onFront({ bundle: 'com.example.editor', name: 'Editor' }); sent = dev.sent.length; await go(100);
ok(store.cfg.current === second && dev.sent.length > sent, 'app em foco troca a página e redesenha');
focus.onFront({ bundle: 'com.example.outro', name: 'Outro' }); await go(100);
ok(store.cfg.current === home, 'ao sair do app volta à principal');

// ---------- GIF animado ----------
const { GifWriter } = (await import('omggif')).default as unknown as typeof import('omggif');
const gbuf = Buffer.alloc(512), gw = new GifWriter(gbuf, 4, 4, { loop: 0, palette: [0xff0000, 0x0000ff] });
gw.addFrame(0, 0, 4, 4, new Array(16).fill(0), { delay: 10 }); gw.addFrame(0, 0, 4, 4, new Array(16).fill(1), { delay: 10 });
const gif = gbuf.subarray(0, gw.end());
fs.mkdirSync(UPLOADS, { recursive: true }); fs.writeFileSync(path.join(UPLOADS, 'anim.gif'), gif);
const { decodeGif } = await import('../src/anim.ts');
ok(decodeGif(gif).frames.length === 2, 'GIF de teste com 2 quadros');
set(home, keySlot(4), { image: 'anim.gif' }); await go(100);
const frame = () => Buffer.from(dev.images.get('key4')!.data).toString('base64');
const seen: string[] = []; sent = dev.sent.length;
for (let k = 0; k < 20; k++) { await go(50); if (seen[seen.length - 1] !== frame()) seen.push(frame()); }
ok(new Set(seen).size === 2 && seen.length >= 8 && seen.length <= 11, `quadros do GIF alternam no ritmo (${seen.length} trocas em 1 s)`);
ok(dev.sent.slice(sent).every((k) => k === 'key4'), 'animação só reenvia a tela animada');
set(home, keySlot(4), { image: null }); await go(100); sent = dev.sent.length; await go(500);
ok(dev.sent.length === sent, 'animação para quando o GIF sai');

// ---------- soltar sem executar ----------
ws.display!.set({ sleepMin: 1 });
calls.length = 0; await emit({ t: 'key', i: 2, down: true }); await go(61_000);
ok(dev.asleep && calls.join() === `key ${keySlot(2)} down,key ${keySlot(2)} cancel`, `"soltar" perdido não impede o repouso e não executa (${calls})`);
await emit({ t: 'key', i: 2, down: false }); ws.display!.set({ sleepMin: 0 }); await go(100);
calls.length = 0; await emit({ t: 'key', i: 2, down: false }); await emit({ t: 'key', i: 2, down: false });
await tapKey(2); calls.length = 0; await emit({ t: 'key', i: 2, down: true });
await rt.stop(); ok(calls.join() === `key ${keySlot(2)} down,key ${keySlot(2)} cancel`, `parar solta a tecla sem executar (${calls})`);
sent = dev.sent.length; dev.emit({ t: 'swipe', dir: 'left' }); await go(1000);
ok(dev.sent.length === sent && store.cfg.current === home, 'parado não reage');

// ---------- segurar o knob: firmware com e sem "soltar", com o driver de verdade ----------
for (const withRelease of [true, false]) {
  const t = new MockTransport(), d = await openN4(t, { releaseMs: 60 }), r = new Runtime(ws, d, { host }), wait = (ms: number) => new Promise((res) => setTimeout(res, ms));
  set(store.cfg.current, CTL.dialPress, { action: url(`https://toque-${withRelease}.example`), alt: url(`https://longo-${withRelease}.example`) });
  r.start(); await r.flush();
  const press = (down: boolean) => t.inject(encodeInputForTest({ t: 'dialPress', i: 0, down }));
  if (withRelease) {
    press(true); await wait(20); press(false); await wait(20);   // o primeiro toque ensina que há "soltar"
    press(true); await wait(750); press(false); await wait(30);
    ok(logged(/toque-true/) === 1 && logged(/longo-true/) === 1, `com "soltar": toque curto e segurar (${logged(/toque-true/)}/${logged(/longo-true/)})`);
  } else {
    press(true); await wait(750); press(true); await wait(750);
    ok(logged(/toque-false/) === 2 && logged(/longo-false/) === 0, `sem "soltar": cada aperto vale um toque (${logged(/toque-false/)})`);
  }
  await r.stop(); await d.close();
}
// ---------- textos do N4 em inglês ----------
{
  const { EN } = await import('../src/locales/en.ts');
  const src = ['n4/manager.ts', 'n4/surface.ts', 'n4/runtime.ts', 'dial.ts', 'blocks.ts', 'layout.ts'].map((f) => fs.readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8')).join('\n');
  const missing = [...src.matchAll(/\btr\('((?:[^'\\]|\\.)*)'|\berr: '([^']+)'/g)].map((m) => m[1] ?? m[2]!).filter((k) => !(k in EN));
  ok(!missing.length, `textos do N4 sem inglês: ${missing.join(' | ')}`);
}

// ---------- com o driver de verdade sobre transporte falso ----------
{
  const t = new MockTransport(), d = await openN4(t);
  const r = new Runtime(ws, d, { host });
  r.start(); await r.flush();
  const heads = t.writes.filter((w) => w.toString('latin1', 6, 9) === 'BAT');
  ok(heads.length === 14, `14 imagens enviadas (${heads.length})`);
  ok(heads.every((w) => w.readUInt32BE(9) <= 9000), 'todo JPEG <= 9000 bytes');
  await r.stop(); await d.close();
}

// ---------- manager ----------
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (f: () => boolean) => { for (let k = 0; k < 300 && !f(); k++) await sleep(5); return f(); };
{
  const mdir = path.join(dir, 'm1');
  let present = false, busy = false, opened = 0, device: InstanceType<typeof VirtualDevice> | null = null;
  const backend: HidBackend = {
    async list() { return present ? [{ path: 'p', vendorId: 0x5548, productId: 0x1021, usagePage: 0xffa0, usage: 1, serial: 'S1' }, { path: 'kb', vendorId: 0x5548, productId: 0x1021, usagePage: 1, usage: 6 }] : []; },
    async open(p) { if (busy) throw new BusyError(); ok(p === 'p', 'só abre a interface proprietária'); opened++; return new MockTransport(); },
  };
  const m = createN4Manager({ workspaces, host: null, dir: mdir, allowHid: true, mock: false, scanMs: 10, backend: async () => backend, open: async () => (device = new VirtualDevice()) });
  ok(await until(() => m.status().state === 'searching'), 'procurando');
  busy = true; present = true;
  ok(await until(() => m.status().state === 'busy') && /Stream Dock/.test(m.status().error!), 'app oficial aberto = busy');
  busy = false;
  ok(await until(() => m.status().state === 'connected') && opened === 1, 'conecta');
  ok(await until(() => device!.images.size === 14), 'pinta ao conectar');
  ok(m.inject({ t: 'touch', x: 1, y: 1 }), 'inject no aparelho virtual');
  const first = device!;
  present = false;
  ok(await until(() => m.status().state === 'searching') && first.closed, 'cabo puxado: fecha e volta a procurar');
  present = true;
  ok(await until(() => m.status().state === 'connected' && device !== first && device!.images.size === 14), 'religa e repinta');
  await device!.close();   // erro de USB: o aparelho avisa que fechou
  ok(await until(() => opened === 3 && m.status().state === 'connected'), 'reabre depois de erro');
  m.setEnabled(false);
  ok(await until(() => device!.closed) && !m.status().enabled && m.status().state === 'off', 'desligar fecha o aparelho');
  ok(JSON.parse(fs.readFileSync(path.join(mdir, 'hid.json'), 'utf8')).enabled === false, 'preferência guardada');
  m.setEnabled(true); ok(await until(() => m.status().state === 'connected'), 'religar');
  const before = device!, n = opened;
  m.setSuspended('sleep', true);
  ok(await until(() => before.closed && m.status().state === 'searching'), 'computador dormindo: fecha o aparelho');
  await sleep(60); ok(opened === n, 'dormindo não reabre');
  m.setSuspended('lock', true); m.setSuspended('sleep', false); await sleep(60);
  ok(opened === n && m.status().state !== 'connected', 'acordou ainda bloqueado: continua apagado');
  m.setSuspended('lock', false);
  ok(await until(() => m.status().state === 'connected' && device !== before && device!.images.size === 14), 'desbloqueou: reabre e repinta');
  const unlocked = device!;
  m.setSuspended('lock', true); ok(await until(() => unlocked.closed), 'bloquear a tela apaga');
  m.setSuspended('lock', false); ok(await until(() => m.status().state === 'connected' && device !== unlocked && device!.images.size === 14), 'desbloquear religa');
  const t0 = Date.now(); await m.stop();
  ok(device!.closed && Date.now() - t0 < 800, 'stop fecha rápido');
}
{
  let asked = 0;
  const m = createN4Manager({ workspaces, host: null, dir: path.join(dir, 'm2'), allowHid: false, mock: false, backend: async () => { asked++; return null; } });
  ok(m.status().state === 'off' && asked === 0 && !m.inject({ t: 'swipe', dir: 'left' }), 'allowHid false: nunca toca no USB'); await m.stop();
  const u = createN4Manager({ workspaces, host: null, dir: path.join(dir, 'm3'), allowHid: true, mock: false, scanMs: 10, backend: async () => null });
  ok(await until(() => u.status().state === 'unavailable') && !u.status().plugged, 'sem node-hid: indisponível, sem aparelho à vista'); await u.stop();
  const w = createN4Manager({ workspaces, host: null, dir: path.join(dir, 'm5'), allowHid: true, mock: false, scanMs: 10, open: async () => { throw new Error('falhou ao abrir'); },
    backend: async () => ({ list: async () => [{ path: 'p', vendorId: 0x5548, productId: 0x1021, usagePage: 0xffa0, usage: 1, serial: 'S1' }], open: async () => new MockTransport() }) });
  ok(await until(() => w.status().state === 'unavailable') && w.status().plugged === true && w.status().error === 'falhou ao abrir', 'plugado e não abriu: indisponível, com o erro e o aparelho à vista'); await w.stop();
  ok(!w.status().plugged, 'parado: nada à vista');
  const v = createN4Manager({ workspaces, host: null, dir: path.join(dir, 'm4'), allowHid: false, mock: true });
  ok(v.status().state === 'connected' && v.status().serial === 'VIRTUAL', 'mock conecta na hora');
  ok(v.inject({ t: 'swipe', dir: 'left' }), 'mock aceita evento'); await sleep(50);
  v.setEnabled(false); await sleep(20); ok(v.status().state === 'off', 'mock desliga');
  v.setEnabled(true); ok(await until(() => v.status().state === 'connected'), 'mock religa'); await v.stop();
}

console.log = realLog;
fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
console.log(`${total} verificações, ${fails} falha(s)`);
if (fails) { console.error(logs.slice(-40).join('\n')); process.exit(1); }
process.exit(0);
