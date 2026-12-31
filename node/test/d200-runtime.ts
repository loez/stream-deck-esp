// Runtime e manager do D200 com o aparelho virtual e relógio falso. Nada toca no USB nem no sistema (DRYRUN).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-d2rt-'));
Object.assign(process.env, { DECK_DATA: dir, DECK_DRYRUN: '1', DECK_NOHID: '1', DECK_NOMDNS: '1', DECK_NORES: '1', DECK_NOPLUGINS: '1' });
const { Store, emptyButton } = await import('../src/config.ts');
const { Profiles } = await import('../src/profiles.ts');
const { Workspaces } = await import('../src/workspaces.ts');
const { Runtime } = await import('../src/d200/runtime.ts');
const { createD200Manager } = await import('../src/d200/manager.ts');
const { VirtualD200 } = await import('../src/d200/mock.ts');
const { lastPressOf } = await import('../src/press.ts');
import type { PluginApi, Timers } from '../src/n4/types.ts';
import type { Button } from '../src/config.ts';

let checks = 0; const fails: string[] = [];
const log = console.log;
const check = (ok: boolean, what: string, detail = '') => { checks++; if (ok) log(`  ✓ ${what}`); else { fails.push(what + ' ' + detail); log(`  ✗ ${what} ${detail}`); } };
console.log = () => {};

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
  async advance(ms: number, idle: () => Promise<void>) {
    const end = this.t + ms;
    for (;;) {
      const next = [...this.list].filter(([, v]) => v.at <= end).sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
      if (!next) break;
      const [id, v] = next; this.t = v.at;
      if (v.every) v.at += v.every; else this.list.delete(id);
      v.fn(); await idle();
    }
    this.t = end;
  }
}

const esp = new Store(path.join(dir, 'config.json'), path.join(dir, 'settings.json'));
const workspaces = new Workspaces({ store: esp, profiles: new Profiles(esp, dir) }, { dir });
const ws = workspaces.ensureD200(), store = ws.store;
const calls: string[] = [];
const host: PluginApi = {
  async pluginPress(_pid, slot) { calls.push(`press ${slot}`); return [true, 'ok']; },
  pluginKey(_pid, slot, down, cancel) { calls.push(`key ${slot} ${down ? 'down' : cancel ? 'cancel' : 'up'}`); },
  async pluginDial() { calls.push('dial'); return [true, 'ok']; },
};
const set = (slot: number, b: Partial<Button>) => { const pg = store.getPage(store.cfg.current)!; pg.buttons[slot] = { ...emptyButton(), ...b }; store.cfg.rev++; store.bumpSlot(pg.id, slot); };
const clock = new Clock(), dev = new VirtualD200();
const rt = new Runtime(ws, dev, { host, now: clock.now, timers: clock.timers });
const idle = async () => { for (let k = 0; k < 200; k++) { const r = rt as any; if (!r.pending.size && !r.job) return; await Promise.allSettled([...r.pending, r.job]); } };
const go = (ms: number) => clock.advance(ms, idle);
const key = async (i: number, down: boolean) => { dev.emit({ t: 'key', i, down }); await idle(); };

rt.start(); await go(500);
check(dev.images.size === 14 && dev.images.get(13)!.w === 458 && dev.images.get(0)!.w === 196 && dev.commits === 1 && dev.brightness === 80, 'pinta as 14 teclas num commit só', `${dev.images.size} ${dev.commits}`);
const commits = dev.commits; await go(1000); check(dev.commits === commits, 'sem mudança, sem commit');
set(0, { label: 'a', action: { type: 'text', text: 'a' } }); set(1, { label: 'b' }); set(19, { label: 'c' }); await go(500);
check(dev.commits === commits + 1, 'várias mudanças, um commit');

set(0, { action: { type: 'text', text: 'curto' } }); await go(300);
await key(0, true); check(lastPressOf(store)?.i === 0 && lastPressOf(store)?.ok === true, 'sem ação de segurar: age no aperto'); await key(0, false);
set(8, { action: { type: 'text', text: 'curto' }, alt: { type: 'page', op: 'next' } }); store.cfg.pages.push({ id: store.cfg.next_id++, name: 'Dois', buttons: Array.from({ length: 24 }, emptyButton) }); await go(300);
const one = store.cfg.current;
await key(5, true); await go(100); await key(5, false); check(store.cfg.current === one && lastPressOf(store)?.i === 5, 'toque curto executa ao soltar');
await key(5, true); await go(700); check(store.cfg.current !== one, 'segurar 600 ms executa a outra ação'); await key(5, false);
{ const { view } = await import('../src/timers.ts'), tm = { type: 'widget', kind: 'stopwatch', tid: 'aaaaaaaa-0000-4000-8000-000000000001' }; store.switchTo(one, false); set(1, { action: tm });   // cronômetro: toque curto começa, segurar zera
  await key(1, true); await go(100); await key(1, false); await idle(); check(view(tm).phase === 'running', 'D200: toque no cronômetro começa');
  await key(1, true); await go(700); await key(1, false); await idle(); check(view(tm).phase === 'idle', 'D200: segurar zera o cronômetro'); }
store.switchTo(one); await go(500);

set(19, { action: { type: 'plugin', plugin: 'x', action: 'x.y', actionid: '0', settings: {} } }); await go(300);
calls.length = 0; await key(13, true); await key(13, false);
check(calls.join() === 'key 19 down,key 19 up,press 19', 'plugin na janela larga: keydown/keyup', calls.join());

// barra fixa embaixo: aparece em todas as páginas, janela larga 458x196 e clique funciona na página 2
store.setDock('bottom');
const dockPg = store.dockPage()!;
dockPg.buttons[16] = { ...emptyButton(), label: 'Fixo', action: { type: 'text', text: 'barra' } };
dockPg.buttons[19] = { ...emptyButton(), label: 'Largo', action: { type: 'text', text: 'largo' } };
store.cfg.rev++; store.bumpSlot(dockPg.id, 16); store.bumpSlot(dockPg.id, 19);
await go(400);
const dockKeyImg = Buffer.from(dev.images.get(10)!.data), dockWideImg = Buffer.from(dev.images.get(13)!.data);
const two = store.cfg.pages.find((p) => p.id !== one && !p.dock)!.id;
store.switchTo(two); await go(400);
check(dev.images.get(13)!.w === 458 && Buffer.from(dev.images.get(10)!.data).equals(dockKeyImg) && Buffer.from(dev.images.get(13)!.data).equals(dockWideImg), 'barra fixa permanece igual ao trocar de página');
await key(10, true); await key(10, false);
check(lastPressOf(store)?.i === 10 && lastPressOf(store)?.ok === true, 'toque na barra fixa funciona na outra página');
await key(13, true); await key(13, false);
check(lastPressOf(store)?.i === 13 && lastPressOf(store)?.ok === true, 'toque na janela larga da barra fixa funciona');
// embaixo (só as 3 teclas): janela larga muda conforme a página enquanto os 3 botões ficam fixos
store.getPage(two)!.buttons[19] = { ...emptyButton(), label: 'Pagina2', action: { type: 'text', text: 'p2' } };
store.setDock('bottom', false); await go(400);
const p2WideImg = Buffer.from(dev.images.get(13)!.data);
check(Buffer.from(dev.images.get(10)!.data).equals(dockKeyImg) && !p2WideImg.equals(dockWideImg), 'só as 3 teclas: teclas 10..12 ficam fixas e a janela larga vem da página');
store.switchTo(one); await go(400);
check(Buffer.from(dev.images.get(10)!.data).equals(dockKeyImg) && !Buffer.from(dev.images.get(13)!.data).equals(p2WideImg), 'trocar de página muda a janela larga mantendo as 3 teclas fixas');
store.setDock(null); store.switchTo(one); await go(400);

const before = Buffer.from(dev.images.get(2)!.data);
set(2, { action: { type: 'url', url: '' } }); await go(300);
const idleImg = Buffer.from(dev.images.get(2)!.data);
await key(2, true); await go(300); await key(2, false);
check(!Buffer.from(dev.images.get(2)!.data).equals(idleImg) && !before.equals(idleImg), 'erro vira aviso na própria tecla');
await go(2000); check(Buffer.from(dev.images.get(2)!.data).equals(idleImg), 'o aviso some');

ws.display!.set({ sleepMin: 1, brightness: 40 }); await go(500); check(dev.brightness === 40, 'brilho');
await go(61_000); check(dev.asleep, 'apaga depois do tempo sem uso');
const page0 = store.cfg.current; await key(8, true); await key(8, false); await go(500);
check(!dev.asleep && store.cfg.current === page0, 'o toque que acorda não executa nada');
// ---------- GIF animado (limites: anim.ts) ----------
{
  const { GifWriter } = (await import('omggif')).default ?? await import('omggif');
  const gif = (w: number, frames: number[]) => { const buf = Buffer.alloc(w * w * frames.length * 2 + 2048), gw = new GifWriter(buf, w, w, { palette: [0, 0xff0000, 0x00ff00, 0x0000ff], loop: 0 }); for (const c of frames) gw.addFrame(0, 0, w, w, new Uint8Array(w * w).fill(c), { delay: 30 }); return buf.subarray(0, gw.end()); };
  const { UPLOADS } = await import('../src/env.ts'); fs.mkdirSync(UPLOADS, { recursive: true });
  fs.writeFileSync(path.join(UPLOADS, 'anima.gif'), gif(32, [1, 2, 3]));
  { const { animOf } = await import('../src/d200/anim.ts'); fs.writeFileSync(path.join(UPLOADS, 'curto.gif'), (() => { const buf = Buffer.alloc(8192), gw = new GifWriter(buf, 8, 8, { palette: [0, 0xff0000] }); for (const c of [0, 1]) gw.addFrame(0, 0, 8, 8, new Uint8Array(64).fill(c), { delay: 2 }); return buf.subarray(0, gw.end()); })());
    set(0, { image: 'curto.gif' }); let a = null; for (let k = 0; k < 100 && !a; k++) { a = await animOf(store, store.cfg.current, 0, 0, undefined, () => {}); if (!a) await new Promise((r) => setTimeout(r, 20)); }
    check(a?.idx.length === 2 && a.delay[0] === 250, 'GIF de volta muito curta ainda anima (2 quadros)', JSON.stringify(a?.delay)); }
  const pg = store.getPage(store.cfg.current)!; pg.buttons.fill(emptyButton()); for (let k = 0; k < pg.buttons.length; k++) pg.buttons[k] = emptyButton();
  for (const slot of [0, 1, 2, 3, 4, 8]) set(slot, { image: 'anima.gif' });
  const px = (i: number) => { const im = dev.images.get(i)!, k = (60 * im.w + 98) * 4; return `${im.data[k]},${im.data[k + 1]},${im.data[k + 2]}`; };
  const waitFrame = async () => { for (let k = 0; k < 100 && px(0) === '22,22,26'; k++) { await new Promise((r) => setTimeout(r, 20)); await go(100); } };
  await go(1000); await waitFrame();
  const seen = new Set<string>(), other = new Set<string>(); let c0 = dev.commits;
  for (let k = 0; k < 20; k++) { await go(100); seen.add(px(0)); other.add(px(8)); }
  check(seen.size >= 3, 'o GIF anima na tecla', [...seen].join(' '));
  check(dev.commits - c0 <= 9 && dev.commits - c0 >= 4, 'no máximo ~4 envios por segundo', String(dev.commits - c0));
  check(other.size === 1, 'no máximo 4 teclas animadas: a 6ª fica parada', [...other].join(' '));
  dev.emit({ t: 'key', i: 9, down: true }); dev.emit({ t: 'key', i: 9, down: false }); await idle(); await go(100); c0 = dev.commits; await go(200);
  check(dev.commits === c0, 'a animação espera logo depois de um toque', String(dev.commits - c0));
  rt.setLocked(true); await go(500); c0 = dev.commits; await go(3000);
  check(dev.asleep && dev.commits === c0, 'bloqueado: não envia quadros', String(dev.commits - c0));
  rt.setLocked(false); await go(1500); c0 = dev.commits; await go(1000);
  check(!dev.asleep && dev.commits > c0, 'ao desbloquear volta a animar');
  ws.display!.set({ sleepMin: 1 }); await go(61_000); c0 = dev.commits; await go(3000);
  check(dev.asleep && dev.commits === c0, 'em repouso não envia quadros', String(dev.commits - c0));
  ws.display!.set({ sleepMin: 0 }); await go(500);
  for (const slot of [0, 1, 2, 3, 4, 8]) set(slot, {});
  await go(1000); c0 = dev.commits; await go(1500);
  check(dev.commits === c0, 'tirou os GIFs: para de enviar', String(dev.commits - c0));
}
await rt.stop();

// ---------- manager: bloqueio e suspensão, com backend e driver falsos ----------
const wait = (ms = 60) => new Promise((r) => setTimeout(r, ms));
const info = { path: 'c', vendorId: 0x2207, productId: 0x0019, usagePage: 0x0c, usage: 1, interface: 0, serial: 'S1' };
const opened: { dev: InstanceType<typeof VirtualD200>; asleep: boolean }[] = [];
let plugged = true;
const m = createD200Manager({
  workspaces, host: null, dir: workspaces.d200Dir, allowHid: true, mock: false, scanMs: 10,
  backend: async () => ({ list: async () => (plugged ? [info] : []), open: async () => ({ close: async () => {} }) as any }),
  open: async (_t, opts) => { const d = new VirtualD200(); d.asleep = !!opts?.asleep; opened.push({ dev: d, asleep: !!opts?.asleep }); return d; },
});
const last = () => opened[opened.length - 1]!.dev;
await wait(150);
check(m.status().state === 'connected' && opened.length === 1 && !last().asleep, 'manager abre o aparelho');
set(5, { action: { type: 'page', op: 'next' } });
m.setSuspended('lock', true); await wait();
check(m.status().state === 'connected' && last().asleep && !last().closed, 'bloqueio: apaga sem soltar o aparelho');
const antes = store.cfg.current; last().emit({ t: 'key', i: 5, down: true }); last().emit({ t: 'key', i: 5, down: false }); await wait();
check(last().asleep && store.cfg.current === antes, 'bloqueado: tecla não executa nem acorda');
plugged = false; await wait(); last().close(); await wait(); plugged = true; await wait(400);
check(opened.length === 2 && opened[1]!.asleep && last().asleep && last().images.size === 0, 'replug bloqueado: abre já apagado', `${opened.length}`);
m.setSuspended('sleep', true); await wait();
check(last().closed && last().closedDark && m.status().state !== 'connected', 'suspensão: fecha sem acender');
await wait(); check(opened.length === 2, 'dormindo não reabre');
m.setSuspended('sleep', false); await wait(200);
check(opened.length === 3 && opened[2]!.asleep && last().asleep, 'acordou ainda bloqueado: reabre apagado');
m.setSuspended('lock', false); await wait(400);
check(!last().asleep && last().images.size === 14 && last().brightness === 40, 'desbloqueou: acende e pinta', `${last().asleep} ${last().images.size} ${last().brightness}`);
m.setSuspended('sleep', true); await wait(); m.setSuspended('lock', true); m.setSuspended('sleep', false); await wait(200);
check(opened.length === 4 && last().asleep, 'dormir e depois bloquear: volta apagado');
m.setSuspended('lock', false); await wait(300); check(!last().asleep, '...e acende ao desbloquear');
m.setEnabled(false); await wait();
check(m.status().state === 'off' && last().closed && !last().closedDark && JSON.parse(fs.readFileSync(path.join(workspaces.d200Dir, 'hid.json'), 'utf8')).enabled === false, 'desligar é lembrado e devolve o brilho');
await m.stop();
const mf = createD200Manager({ workspaces, host: null, dir: path.join(workspaces.d200Dir, 'falha'), allowHid: true, mock: false, scanMs: 10, open: async () => { throw new Error('falhou ao abrir'); },
  backend: async () => ({ list: async () => [info], open: async () => ({ close: async () => {} }) as any }) });
await wait(150);
check(mf.status().state === 'unavailable' && mf.status().plugged === true && mf.status().error === 'falhou ao abrir', 'plugado e não abriu: indisponível, com o erro e o aparelho à vista');
await mf.stop(); check(!mf.status().plugged, 'parado: nada à vista');
const mm = createD200Manager({ workspaces, host: null, dir: workspaces.d200Dir, allowHid: false, mock: true });
mm.setEnabled(true); await wait();
check(mm.status().state === 'connected' && mm.status().model === 'D200H', 'manager com o aparelho virtual');
await mm.stop();

fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
log('\n' + '='.repeat(60) + `\n${checks} verificações, ${fails.length} falha(s)`); process.exit(fails.length ? 1 : 0);
